import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

import { apply } from '../index.js'

let home
const UUID = '11111111-2222-4333-8444-555555555555'

/** A minimal stand-in for the Cordis context DSH hands to a host plugin. */
function fakeHost({ withServer = true, registry = {} } = {}) {
  const routes = []
  const effects = []
  const disposers = []
  const scope = {
    webServer: withServer ? { register: (route) => { routes.push(route); return () => {} } } : undefined,
    workspaceRegistry: registry,
    waterfall: async () => [],
    logger: {},
    get: () => undefined,
    effect: (fn, label) => { effects.push(label); const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
  }
  const ctx = {
    injected: null,
    inject(names, callback) {
      this.injected = names
      callback(scope)
    },
  }
  return { ctx, routes, effects, dispose: () => disposers.forEach((dispose) => dispose()) }
}

function request(url, method = 'GET') {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { host: '127.0.0.1:59760' }
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}

const response = () => ({
  writeHead(code) { this.code = code },
  end(text) { this.json = JSON.parse(text) },
})

before(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'session-tree-smoke-'))
  process.env.DSH_HOME = home
  const folder = path.join(home, 'sessions', '--proj--', `session-${UUID}`)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'session.v4.jsonl.zstd'), 'log')
})

after(async () => {
  delete process.env.DSH_HOME
  await rm(home, { recursive: true, force: true })
})

describe('host entry as DSH loads it', () => {
  it('asks for the two services it needs and registers all five routes plus the startup sweep', () => {
    const host = fakeHost()
    apply(host.ctx)
    assert.deepEqual(host.ctx.injected, ['webServer', 'workspaceRegistry'])
    assert.deepEqual(host.routes.map((r) => [r.kind, r.path]), [['exact', '/session-tree/plan'], ['exact', '/session-tree/delete'], ['exact', '/session-tree/links'], ['exact', '/session-tree/link'], ['exact', '/session-tree/knowledge']])
    assert.ok(host.routes.every((r) => typeof r.handler === 'function'))
    assert.deepEqual(host.effects, ['session-tree: plan route', 'session-tree: delete route', 'session-tree: links route', 'session-tree: link route', 'session-tree: knowledge route', 'session-tree: startup sweep'])
    host.dispose() // clears the sweep timer, so the test process can exit
  })

  it('serves the knowledge route through the registered handler', async () => {
    const host = fakeHost()
    apply(host.ctx)
    const knowledge = host.routes.find((r) => r.path === '/session-tree/knowledge')
    const res = response()
    await knowledge.handler(request('/session-tree/knowledge'), res)
    assert.equal(res.code, 400, 'no sessionId -> 400, from the real handler')
    host.dispose()
  })

  it('serves a plan from $DSH_HOME through the registered handler', async () => {
    const host = fakeHost()
    apply(host.ctx)
    const plan = host.routes.find((r) => r.path === '/session-tree/plan')
    const res = response()
    await plan.handler(request(`/session-tree/plan?sessionId=session-${UUID}`), res)
    assert.equal(res.code, 200)
    assert.equal(res.json.plan.sessions[0].hasFolder, true)
    host.dispose()
  })

  it('registers nothing, and does not throw, when the web server is unavailable', () => {
    const host = fakeHost({ withServer: false })
    assert.doesNotThrow(() => apply(host.ctx))
    assert.deepEqual(host.routes, [])
    host.dispose()
  })

  it('on a brand-new DSH (empty home, no sessions folder at all): plan answers, delete says unknown, sweep is a no-op', async () => {
    const virgin = await mkdtemp(path.join(os.tmpdir(), 'session-tree-virgin-'))
    const previous = process.env.DSH_HOME
    process.env.DSH_HOME = virgin
    try {
      const host = fakeHost({ registry: { archivedSessionIds: [], pinnedSessionIds: [], list: () => [], sessionKnown: async () => false } })
      apply(host.ctx)
      const id = 'session-99999999-2222-4333-8444-555555555555'
      const plan = host.routes.find((r) => r.path === '/session-tree/plan')
      let res = response()
      await plan.handler(request(`/session-tree/plan?sessionId=${id}`), res)
      assert.equal(res.code, 200)
      assert.equal(res.json.plan.sessions[0].hasFolder, false)
      const del = host.routes.find((r) => r.path === '/session-tree/delete')
      res = response()
      const req = request('/session-tree/delete', 'POST')
      req.headers['x-session-tree-intent'] = 'delete'
      req.headers['content-type'] = 'application/json'
      process.nextTick(() => { req.emit('data', Buffer.from(JSON.stringify({ sessionId: id }))); req.emit('end') })
      await del.handler(req, res)
      assert.equal(res.code, 404)
      assert.equal(res.json.error, 'unknown session')
      host.dispose()
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
      await rm(virgin, { recursive: true, force: true })
    }
  })

  it('refuses the delete route for an unauthenticated-looking request without touching disk', async () => {
    const host = fakeHost()
    apply(host.ctx)
    const del = host.routes.find((r) => r.path === '/session-tree/delete')
    const res = response()
    await del.handler(request('/session-tree/delete', 'POST'), res)
    assert.equal(res.code, 403) // no intent header
    host.dispose()
  })
})
