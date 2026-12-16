import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { createApi, DELETE_ROUTE, INTENT_HEADER, PLAN_ROUTE } from '../api.js'
import { createSessionStore } from '../delete-core.js'

const U = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const top = (n) => `session-${U(n)}`

let home
let store
let events
let activity // sessionId -> activity array
let registry
let connection
let known
let knownError
let archivedIds
let pinnedIds

const exists = async (p) => {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function seed(id, children = [], key = '--A--') {
  const folder = path.join(home, 'sessions', key, id)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'session.v4.jsonl.zstd'), 'log')
  // Real layout: the cache is named by the exact id - `session-<uuid>.json`, but a child's is `<uuid>.json`.
  const file = path.join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({
    record: { rows: { title: { val: `t-${id.slice(-12)}` }, subagentCatalog: { val: { head: { values: children.map((childId) => ({ childId })) } } } } },
  }))
}

function makeReq({ method = 'POST', url = DELETE_ROUTE, headers = {}, body } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { host: '127.0.0.1:59760', 'content-type': 'application/json', [INTENT_HEADER]: 'delete', ...headers }
  req.socket = { remoteAddress: '127.0.0.1' }
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
    req.emit('end')
  })
  return req
}

const makeRes = () => ({
  writeHead(code) { this.code = code },
  end(text) { this.json = JSON.parse(text) },
})

function makeApi({ withRegistry = true } = {}) {
  return createApi({
    store,
    getRegistry: () => (withRegistry ? registry : undefined),
    activityOf: async (id) => {
      if (activity.get(id) instanceof Error) throw activity.get(id)
      return activity.get(id) ?? []
    },
    getConnection: () => connection,
    logger: {},
    sleep: async () => {},
  })
}

before(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'session-tree-api-'))
  store = createSessionStore({ home })
})

after(async () => {
  await rm(home, { recursive: true, force: true })
})

beforeEach(async () => {
  await rm(path.join(home, 'sessions'), { recursive: true, force: true })
  await rm(path.join(home, 'storages'), { recursive: true, force: true })
  events = []
  activity = new Map()
  connection = undefined
  known = new Set()
  knownError = false
  archivedIds = []
  pinnedIds = []
  registry = {
    list: () => [{ detachSession: async (id) => events.push(['detach', id]) }, { detachSession: async (id) => events.push(['detach2', id]) }],
    unpinSession: async (id) => events.push(['unpin', id]),
    unarchiveSession: async (id) => events.push(['unarchive', id]),
    archiveSession: async (id, options) => events.push(['archive', id, options]),
    stopSessionActivity: async (id) => events.push(['stop', id]),
    replaceHeaderIndex: async () => events.push(['reindex']),
    listStoredHeaders: async () => [],
    // What the host still lists after the files are gone (in-memory leftovers).
    sessionKnown: async (id) => { if (knownError) throw new Error('storage fault'); return known.has(id) },
    archivedSessionIds: archivedIds,
    pinnedSessionIds: pinnedIds,
  }
})

const run = async (api, request) => {
  const res = makeRes()
  await api.deleteHandler(makeReq(request), res)
  return res
}

describe('who may call', () => {
  it('refuses wrong method, missing intent header, wrong content type and foreign origin', async () => {
    await seed(top(1))
    const api = makeApi()
    assert.equal((await run(api, { method: 'GET', body: {} })).code, 405)
    assert.equal((await run(api, { headers: { [INTENT_HEADER]: undefined }, body: { sessionId: top(1) } })).code, 403)
    assert.equal((await run(api, { headers: { 'content-type': 'text/plain' }, body: { sessionId: top(1) } })).code, 415)
    assert.equal((await run(api, { headers: { origin: 'http://evil.example' }, body: { sessionId: top(1) } })).code, 403)
    assert.equal((await run(api, { headers: { 'sec-fetch-site': 'cross-site' }, body: { sessionId: top(1) } })).code, 403)
    assert.notEqual(await store.folderOf(top(1)), null, 'nothing may be deleted by a refused call')
    assert.deepEqual(events, [])
  })

  it('accepts the same-origin Origin header and defers to the connection service', async () => {
    await seed(top(2))
    const api = makeApi()
    const ok = await run(api, { headers: { origin: 'http://127.0.0.1:59760' }, body: { sessionId: top(2) } })
    assert.equal(ok.code, 200)
    await seed(top(3))
    connection = { requestRejection: () => 401 }
    const denied = await run(makeApi(), { body: { sessionId: top(3) } })
    assert.equal(denied.code, 401)
    assert.notEqual(await store.folderOf(top(3)), null)
  })

  it('rejects malformed bodies and hostile ids with 400, unknown sessions with 404', async () => {
    const api = makeApi()
    assert.equal((await run(api, { body: '{not json' })).code, 400)
    assert.equal((await run(api, { body: { sessionId: '../../x' } })).code, 400)
    assert.equal((await run(api, { body: { sessionId: 7 } })).code, 400)
    assert.equal((await run(api, { body: { sessionId: top(99) } })).code, 404)
  })
})

describe('delete', () => {
  it('removes files first, then cleans the registry for every removed id', async () => {
    await seed(top(10), [U(11)])
    await seed(U(11))
    const res = await run(makeApi(), { body: { sessionId: top(10) } })
    assert.equal(res.code, 200)
    assert.equal(res.json.ok, true)
    assert.deepEqual(res.json.removed.sort(), [top(10), U(11)].sort())
    assert.equal(await store.folderOf(top(10)), null)
    assert.equal(await store.folderOf(U(11)), null)
    for (const id of [top(10), U(11)]) {
      for (const tag of ['detach', 'detach2', 'unpin', 'unarchive']) {
        assert.equal(events.some(([name, who]) => name === tag && who === id), true, `${tag} ${id}`)
      }
    }
    assert.equal(events[0][0], 'reindex', 'header index refreshed first, so the "still listed?" check sees fresh data')
    assert.deepEqual(res.json.registry.hidden, [], 'nothing was left over in the host, so nothing needs hiding')
    assert.equal(events.some(([name]) => name === 'archive'), false, 'idle sessions are not archived first')
  })

  it('refuses while work is running, and deletes nothing', async () => {
    await seed(top(20), [U(21)])
    await seed(U(21))
    activity.set(U(21), [{ kind: 'subagent' }])
    const res = await run(makeApi(), { body: { sessionId: top(20) } })
    assert.equal(res.code, 409)
    assert.equal(res.json.error, 'active')
    assert.deepEqual(res.json.active, [{ id: U(21), kinds: ['subagent'] }])
    assert.notEqual(await store.folderOf(top(20)), null)
    assert.notEqual(await store.folderOf(U(21)), null)
    assert.deepEqual(events, [])
  })

  it('fails closed when the activity check itself fails', async () => {
    await seed(top(25))
    activity.set(top(25), new Error('boom'))
    const res = await run(makeApi(), { body: { sessionId: top(25) } })
    assert.equal(res.code, 409)
    assert.deepEqual(res.json.active, [{ id: top(25), kinds: ['unknown'] }])
    assert.notEqual(await store.folderOf(top(25)), null)
  })

  it('stopActivity archives the root first, stops running children, then deletes', async () => {
    await seed(top(30), [U(31)])
    await seed(U(31))
    activity.set(U(31), [{ kind: 'subagent' }])
    // Work ends once it has been asked to stop.
    registry.stopSessionActivity = async (id) => { events.push(['stop', id]); activity.delete(id) }
    const res = await run(makeApi(), { body: { sessionId: top(30), stopActivity: true } })
    assert.equal(res.code, 200)
    const names = events.map(([name]) => name)
    assert.ok(names.indexOf('archive') < names.indexOf('stop'), 'archive (the wake gate) comes first')
    assert.ok(names.indexOf('stop') < names.indexOf('detach'), 'stopping comes before registry cleanup')
    assert.deepEqual(events.find(([name]) => name === 'archive'), ['archive', top(30), { stopActivity: true }])
    assert.equal(await store.folderOf(top(30)), null)
  })

  it('restores the session when running work cannot be stopped', async () => {
    await seed(top(40))
    activity.set(top(40), [{ kind: 'turn' }])
    const res = await run(makeApi(), { body: { sessionId: top(40), stopActivity: true } })
    assert.equal(res.code, 409)
    assert.equal(res.json.error, 'still-active')
    assert.notEqual(await store.folderOf(top(40)), null)
    assert.deepEqual(events.filter(([name]) => name === 'archive' || name === 'unarchive').map(([name]) => name), ['archive', 'unarchive'])
    assert.equal(events.some(([name]) => name === 'detach'), false)
  })

  it('reports a partial failure and keeps the parent for a retry', async () => {
    await seed(top(50), [U(51), U(52)])
    await seed(U(51))
    await seed(U(52))
    await mkdir(path.join(home, 'sessions', '--B--', U(51)), { recursive: true }) // a clashing twin folder
    const res = await run(makeApi(), { body: { sessionId: top(50) } })
    assert.equal(res.code, 500)
    assert.equal(res.json.ok, false)
    assert.deepEqual(res.json.failed.map((f) => f.id), [U(51)])
    assert.deepEqual(res.json.skipped, [top(50)])
    assert.deepEqual(res.json.removed, [U(52)])
    assert.equal(events.some(([name, id]) => name === 'detach' && id === top(50)), false, 'registry keeps the parent')
    assert.notEqual(await store.folderOf(top(50)), null)
  })

  it('still deletes the files when the registry is unavailable and says so', async () => {
    await seed(top(60))
    const res = await run(makeApi({ withRegistry: false }), { body: { sessionId: top(60) } })
    assert.equal(res.code, 200)
    assert.equal(res.json.registry.error, 'workspace registry unavailable')
    assert.equal(await store.folderOf(top(60)), null)
  })

  it('serialises overlapping deletes of the same session', async () => {
    await seed(top(70))
    const api = makeApi()
    const [a, b] = await Promise.all([
      run(api, { body: { sessionId: top(70) } }),
      run(api, { body: { sessionId: top(70) } }),
    ])
    assert.deepEqual([a.code, b.code].sort(), [200, 404])
  })

  it('never touches the project directory', async () => {
    const project = path.join(home, 'project')
    await mkdir(project, { recursive: true })
    await writeFile(path.join(project, 'manifest.json'), '{}')
    await seed(top(80))
    await run(makeApi(), { body: { sessionId: top(80) } })
    assert.equal(await exists(path.join(project, 'manifest.json')), true)
  })
})

describe('leftovers in the host', () => {
  it('hides a top-level session the host still lists by archiving it, and says so', async () => {
    await seed(top(300))
    known.add(top(300))
    const res = await run(makeApi(), { body: { sessionId: top(300) } })
    assert.equal(res.code, 200)
    assert.deepEqual(res.json.registry.hidden, [top(300)])
    assert.deepEqual(events.find(([name]) => name === 'archive'), ['archive', top(300), { stopActivity: true }])
    assert.equal(events.some(([name]) => name === 'unarchive'), false, 'a leftover must stay archived, not be un-archived')
    const names = events.map(([name]) => name)
    assert.ok(names.indexOf('reindex') < names.indexOf('archive'), 'the index is refreshed before the check')
    assert.equal(await store.folderOf(top(300)), null, 'the files are gone regardless')
  })

  it('cleans up normally when the host no longer lists it', async () => {
    await seed(top(310))
    const res = await run(makeApi(), { body: { sessionId: top(310) } })
    assert.deepEqual(res.json.registry.hidden, [])
    assert.equal(events.some(([name, id]) => name === 'unarchive' && id === top(310)), true)
    assert.equal(events.some(([name]) => name === 'archive'), false)
  })

  it('never archives sub-sessions: they are not shown in the sidebar and are not registry members', async () => {
    await seed(top(320), [U(321)])
    await seed(U(321))
    known.add(top(320))
    known.add(U(321))
    const res = await run(makeApi(), { body: { sessionId: top(320) } })
    assert.deepEqual(res.json.registry.hidden, [top(320)])
    assert.equal(events.some(([name, id]) => name === 'archive' && id === U(321)), false)
    assert.equal(events.some(([name, id]) => name === 'unarchive' && id === U(321)), true)
  })

  it('treats a failing "still listed?" check as "not listed" when deleting', async () => {
    await seed(top(330))
    knownError = true
    const res = await run(makeApi(), { body: { sessionId: top(330) } })
    assert.equal(res.code, 200)
    assert.deepEqual(res.json.registry.hidden, [])
    assert.equal(events.some(([name, id]) => name === 'unarchive' && id === top(330)), true)
  })
})

describe('startup sweep', () => {
  it('drops archive / pin entries of sessions that exist nowhere, and keeps everything else', async () => {
    await seed(top(400)) // archived and still on disk -> keep
    archivedIds.push(top(400), top(401), top(402)) // 401 gone, 402 gone but the host still lists it -> keep
    pinnedIds.push(top(403)) // gone -> drop
    known.add(top(402))
    const cleaned = await makeApi().sweepDangling()
    assert.deepEqual(cleaned.sort(), [top(401), top(403)].sort())
    for (const id of [top(401), top(403)]) {
      assert.equal(events.some(([name, who]) => name === 'unarchive' && who === id), true, `unarchive ${id}`)
      assert.equal(events.some(([name, who]) => name === 'unpin' && who === id), true, `unpin ${id}`)
    }
    for (const id of [top(400), top(402)]) {
      assert.equal(events.some(([, who]) => who === id), false, `${id} must be left alone`)
    }
  })

  it('never drops an entry when the host cannot tell whether the session exists', async () => {
    archivedIds.push(top(410))
    knownError = true
    assert.deepEqual(await makeApi().sweepDangling(), [])
    assert.deepEqual(events, [])
  })

  it('ignores entries that are not session ids and works without a registry', async () => {
    archivedIds.push('../../etc', 'nonsense')
    assert.deepEqual(await makeApi().sweepDangling(), [])
    assert.deepEqual(await makeApi({ withRegistry: false }).sweepDangling(), [])
  })
})
describe('plan', () => {
  it('describes the subtree with activity and refuses other methods', async () => {
    await seed(top(90), [U(91)])
    await seed(U(91))
    activity.set(U(91), [{ kind: 'job' }])
    const api = makeApi()
    const res = makeRes()
    await api.planHandler(makeReq({ method: 'GET', url: `${PLAN_ROUTE}?sessionId=${top(90)}` }), res)
    assert.equal(res.code, 200)
    assert.deepEqual(res.json.plan.sessions.map((s) => [s.id, s.active]), [[top(90), []], [U(91), ['job']]])
    const bad = makeRes()
    await api.planHandler(makeReq({ method: 'GET', url: `${PLAN_ROUTE}?sessionId=..%2Fx` }), bad)
    assert.equal(bad.code, 400)
    const post = makeRes()
    await api.planHandler(makeReq({ method: 'POST', url: PLAN_ROUTE }), post)
    assert.equal(post.code, 405)
  })
})
