import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { createApi, DELETE_ROUTE, INTENT_HEADER, KNOWLEDGE_ROUTE, LINK_INTENT_VALUE, LINK_ROUTE, LINKS_ROUTE, PLAN_ROUTE } from '../api.js'
import { createSessionStore } from '../delete-core.js'
import { createLinkStore } from '../links-core.js'
import { createKnowledgeSource } from '../knowledge-core.js'

const U = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const top = (n) => `session-${U(n)}`

let home
let store
let links
let knowledge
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
    links,
    knowledge,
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
  links = createLinkStore({ home })
  knowledge = createKnowledgeSource({ home })
})

after(async () => {
  await rm(home, { recursive: true, force: true })
})

beforeEach(async () => {
  await rm(path.join(home, 'sessions'), { recursive: true, force: true })
  await rm(path.join(home, 'storages'), { recursive: true, force: true })
  await rm(links.file, { force: true })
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

describe('links', () => {
  const getLinks = async (api) => {
    const res = makeRes()
    await api.linksHandler(makeReq({ method: 'GET', url: LINKS_ROUTE }), res)
    return res
  }
  const addLink = async (api, body, headers = {}) => {
    const res = makeRes()
    const req = makeReq({ method: 'POST', url: LINK_ROUTE, body, headers: { [INTENT_HEADER]: LINK_INTENT_VALUE, ...headers } })
    await api.linkHandler(req, res)
    return res
  }

  it('GET starts empty and reflects a recorded link', async () => {
    const api = makeApi()
    assert.deepEqual((await getLinks(api)).json.links, {})
    assert.equal((await addLink(api, { parentId: top(50), childId: top(51) })).code, 200)
    assert.deepEqual((await getLinks(api)).json.links, { [top(51)]: top(50) })
  })

  it('link POST enforces method, intent header and content type, and touches no session file', async () => {
    const api = makeApi()
    const res = makeRes()
    await api.linkHandler(makeReq({ method: 'GET', url: LINK_ROUTE }), res)
    assert.equal(res.code, 405, 'GET is refused')
    // A delete-intent header is not a link-intent header.
    const wrongIntent = makeRes()
    await api.linkHandler(makeReq({ method: 'POST', url: LINK_ROUTE, body: { parentId: top(60), childId: top(61) } }), wrongIntent)
    assert.equal(wrongIntent.code, 403, 'needs the link intent')
    const wrongType = await addLink(api, { parentId: top(60), childId: top(61) }, { 'content-type': 'text/plain' })
    assert.equal(wrongType.code, 415)
    const crossSite = await addLink(api, { parentId: top(60), childId: top(61) }, { 'sec-fetch-site': 'cross-site' })
    assert.equal(crossSite.code, 403)
  })

  it('link POST rejects bad ids and cycles with 400', async () => {
    const api = makeApi()
    assert.equal((await addLink(api, { parentId: top(70), childId: 'nope' })).code, 400)
    assert.equal((await addLink(api, { parentId: top(71), childId: top(71) })).code, 400, 'self-link')
    await addLink(api, { parentId: top(72), childId: top(73) })
    await addLink(api, { parentId: top(73), childId: top(74) })
    assert.equal((await addLink(api, { parentId: top(74), childId: top(72) })).code, 400, 'cycle')
  })

  it('a refused link call leaves the map unchanged', async () => {
    const api = makeApi()
    await addLink(api, { parentId: top(80), childId: top(81) })
    await addLink(api, { parentId: top(82), childId: top(81) }) // second parent -> refused
    assert.deepEqual((await getLinks(api)).json.links, { [top(81)]: top(80) })
  })

  it('move:true re-parents and detaches where the plain add would refuse', async () => {
    const api = makeApi()
    await addLink(api, { parentId: top(90), childId: top(91) })
    await addLink(api, { parentId: top(90), childId: top(92) })
    assert.equal((await addLink(api, { parentId: top(92), childId: top(91), move: true })).code, 200, '91 under 92')
    assert.deepEqual((await getLinks(api)).json.links, { [top(91)]: top(92), [top(92)]: top(90) })
    assert.equal((await addLink(api, { parentId: null, childId: top(91), move: true })).code, 200, 'detach')
    assert.deepEqual((await getLinks(api)).json.links, { [top(92)]: top(90) })
    assert.equal((await addLink(api, { parentId: top(92), childId: top(90), move: true })).code, 400, 'would close a cycle')
  })

  it('move without a child id is a 400', async () => {
    const api = makeApi()
    assert.equal((await addLink(api, { parentId: null, move: true })).code, 400)
  })

  it('plan lists a linked sub-session inside the subtree', async () => {
    await seed(top(300))
    await seed(top(301))
    await addLink(makeApi(), { parentId: top(300), childId: top(301) })
    const res = makeRes()
    await makeApi().planHandler(makeReq({ method: 'GET', url: `${PLAN_ROUTE}?sessionId=${top(300)}` }), res)
    assert.deepEqual(res.json.plan.sessions.map((s) => s.id).sort(), [top(300), top(301)].sort())
    assert.equal(res.json.plan.sessions.find((s) => s.id === top(301)).parentId, top(300))
  })

  it('delete takes a linked sub-session with it and forgets the link', async () => {
    await seed(top(310))
    await seed(top(311))
    await addLink(makeApi(), { parentId: top(310), childId: top(311) })
    const res = await run(makeApi(), { body: { sessionId: top(310) } })
    assert.equal(res.code, 200)
    assert.deepEqual(res.json.removed.sort(), [top(310), top(311)].sort())
    assert.equal(await store.folderOf(top(311)), null, 'the linked child was deleted too')
    assert.deepEqual((await getLinks(makeApi())).json.links, {}, 'the link was pruned')
  })

  it('deleting a linked child leaves its link parent, and every other session, alone', async () => {
    await seed(top(320))
    await seed(top(321))
    await seed(top(322))
    await addLink(makeApi(), { parentId: top(321), childId: top(320) }) // 320 is a sub-session of 321
    const res = await run(makeApi(), { body: { sessionId: top(320) } }) // delete the child only
    assert.equal(res.code, 200)
    assert.equal(await store.folderOf(top(320)), null, 'the child is gone')
    assert.notEqual(await store.folderOf(top(321)), null, 'its link parent is a different session, untouched')
    assert.notEqual(await store.folderOf(top(322)), null, 'an unrelated session is untouched')
    assert.deepEqual((await getLinks(makeApi())).json.links, {}, 'the child link was pruned')
  })
})

describe('knowledge', () => {
  const getKnowledge = async (api, url) => {
    const res = makeRes()
    await api.knowledgeHandler(makeReq({ method: 'GET', url }), res)
    return res
  }

  it('answers GET only and demands a validated sessionId', async () => {
    const api = makeApi()
    const post = makeRes()
    await api.knowledgeHandler(makeReq({ method: 'POST', url: KNOWLEDGE_ROUTE }), post)
    assert.equal(post.code, 405)
    assert.equal((await getKnowledge(api, KNOWLEDGE_ROUTE)).code, 400, 'no id')
    assert.equal((await getKnowledge(api, `${KNOWLEDGE_ROUTE}?sessionId=../etc`)).code, 400, 'path-shaped id')
  })

  it('404 without a cache file, 200 with the digest when one exists', async () => {
    const api = makeApi()
    assert.equal((await getKnowledge(api, `${KNOWLEDGE_ROUTE}?sessionId=${top(400)}`)).code, 404)
    await seed(top(401))
    const file = path.join(home, 'storages', 'session_projcache', 'sessions', `${top(401)}.json`)
    await writeFile(file, JSON.stringify({ record: { rows: { title: { val: 'Parent' }, turnOutline: { val: { turns: [{ prompt: 'do', response: 'did' }] } } } } }))
    const res = await getKnowledge(api, `${KNOWLEDGE_ROUTE}?sessionId=${top(401)}`)
    assert.equal(res.code, 200)
    assert.equal(res.json.knowledge.title, 'Parent')
    assert.deepEqual(res.json.knowledge.turns, [{ prompt: 'do', response: 'did' }])
  })
})
