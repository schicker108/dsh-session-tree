import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { before, describe, it } from 'node:test'
import vm from 'node:vm'

let buildTree
let buildActive
let buildPinned
let moveCandidates
let buildBriefing
let workspaceIdFor
let doneStore
let forkMessage
let dictionaries
let clientSource

before(async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  clientSource = source
  let definition
  const storage = new Map()
  const sandbox = {
    window: {
      __ModuleLoader__: { load: (def) => { definition = def } },
      localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    },
  }
  vm.runInNewContext(source, sandbox)
  const stubReact = { Component: class {}, createElement: () => null, useCallback: () => null, useEffect: () => null, useMemo: () => null, useRef: () => null, useState: () => null, useSyncExternalStore: () => null }
  const module = definition.factory((name) => (name === 'react' ? stubReact : {}))
  // The builder runs in a vm realm, so its arrays have a foreign prototype; a JSON round trip
  // hands the assertions plain same-realm values.
  buildTree = (input) => JSON.parse(JSON.stringify(module.__test.buildTree(input)))
  buildActive = (tree) => JSON.parse(JSON.stringify(module.__test.buildActive(tree)))
  buildPinned = (tree) => JSON.parse(JSON.stringify(module.__test.buildPinned(tree)))
  moveCandidates = (...args) => JSON.parse(JSON.stringify(module.__test.moveCandidates(...args)))
  buildBriefing = (...args) => module.__test.buildBriefing(...args)
  workspaceIdFor = (...args) => module.__test.workspaceIdFor(...args)
  doneStore = module.__test.doneStore
  forkMessage = (...args) => module.__test.forkMessage(...args)
  dictionaries = JSON.parse(JSON.stringify(module.__test.dictionaries))
})

const row = (id, extra = {}) => ({ id, displayTitle: id, running: false, blank: false, updatedAt: 0, ...extra })
const ws = (workspaceId, title, sessionIds) => ({ workspaceId, title, path: `C:\\${title}`, sessionIds })
const world = () => ({
  workspaces: { items: [ws('w1', 'Alpha', ['session-a', 'session-b']), ws('w2', 'Beta', ['session-c'])] },
  sessions: {
    byId: {
      'session-a': row('session-a', { displayTitle: 'Alpha root' }),
      'session-b': row('session-b', { displayTitle: 'Alpha second' }),
      'session-c': row('session-c', { displayTitle: 'Beta root' }),
      'kid-1': row('kid-1', { displayTitle: 'Child one', parentId: 'session-a', origin: 'subagent', updatedAt: 5 }),
      'kid-2': row('kid-2', { displayTitle: 'Child two', parentId: 'session-a', origin: 'subagent', updatedAt: 9 }),
      'grandkid': row('grandkid', { displayTitle: 'Grandchild', parentId: 'kid-1', origin: 'subagent' }),
    },
  },
})

describe('buildTree', () => {
  it('groups sessions by workspace and nests sub-sessions, newest child first', () => {
    const tree = buildTree(world())
    assert.deepEqual(tree.map((w) => [w.title, w.total]), [['Alpha', 2], ['Beta', 1]])
    const a = tree[0].top[0]
    assert.equal(a.title, 'Alpha root')
    assert.deepEqual(a.children.map((c) => c.id), ['kid-2', 'kid-1'])
    assert.deepEqual(a.children[1].children.map((c) => c.id), ['grandkid'])
    assert.equal(a.descendants, 3)
  })

  it('shows a workspace added later without any code change', () => {
    const data = world()
    data.workspaces.items.push(ws('w3', 'Gamma', ['session-d']))
    data.sessions.byId['session-d'] = row('session-d', { displayTitle: 'Gamma root' })
    assert.deepEqual(buildTree(data).map((w) => w.title), ['Alpha', 'Beta', 'Gamma'])
  })

  it('puts archived sessions in their own list and pinned ones first', () => {
    const data = world()
    const tree = buildTree({ ...data, archived: ['session-a'], pinned: ['session-b'] })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['session-b'])
    assert.equal(tree[0].top[0].pinned, true)
    assert.deepEqual(tree[0].archived.map((n) => n.id), ['session-a'])
    assert.equal(tree[0].total, 2)
  })

  it('skips idle blank sessions, unknown ids and orphaned children', () => {
    const data = world()
    data.workspaces.items[0].sessionIds.push('session-blank', 'session-missing')
    data.sessions.byId['session-blank'] = row('session-blank', { blank: true })
    data.sessions.byId['orphan'] = row('orphan', { parentId: 'nobody', origin: 'subagent' })
    const ids = buildTree(data)[0].top.map((n) => n.id)
    assert.deepEqual(ids, ['session-a', 'session-b'])
  })

  it('flags a session as busy when it, or anything below it, is running', () => {
    const data = world()
    data.sessions.byId.grandkid.running = true
    const root = buildTree(data)[0].top[0]
    assert.equal(root.running, false)
    assert.equal(root.anyRunning, true)
    assert.equal(root.children.find((c) => c.id === 'kid-1').anyRunning, true)
    assert.equal(root.children.find((c) => c.id === 'kid-2').anyRunning, false)
    assert.equal(buildTree(world())[0].top[0].anyRunning, false, 'nothing running, nothing busy')
  })

  it('survives a parent cycle', () => {
    const data = world()
    data.sessions.byId['kid-1'].parentId = 'grandkid'
    data.sessions.byId['grandkid'].parentId = 'kid-1'
    assert.doesNotThrow(() => buildTree(data))
  })

  it('filter: a matching parent keeps all its sub-sessions', () => {
    const tree = buildTree({ ...world(), filter: 'alpha root' })
    assert.equal(tree.length, 1)
    assert.equal(tree[0].top[0].descendants, 3)
  })

  it('filter: a matching child keeps only its branch, force-open, and hides empty workspaces', () => {
    const tree = buildTree({ ...world(), filter: 'grandchild' })
    assert.deepEqual(tree.map((w) => w.title), ['Alpha'])
    const root = tree[0].top[0]
    assert.equal(root.forceOpen, true)
    assert.deepEqual(root.children.map((c) => c.id), ['kid-1'])
    assert.deepEqual(root.children[0].children.map((c) => c.id), ['grandkid'])
  })

  it('filter with no match returns nothing', () => {
    assert.deepEqual(buildTree({ ...world(), filter: 'zzz' }), [])
  })

  it('handles empty input', () => {
    assert.deepEqual(buildTree({ workspaces: { items: [] }, sessions: { byId: {} } }), [])
    assert.deepEqual(buildTree({}), [])
  })

  // ─── plugin sub-session links ───
  it('links: nests a linked ordinary session under its parent, and takes it out of top level', () => {
    const data = world()
    // session-b was forked from session-a: it stays an ordinary session but nests under a.
    const tree = buildTree({ ...data, links: { 'session-b': 'session-a' } })
    const a = tree[0].top.find((n) => n.id === 'session-a')
    const topIds = tree[0].top.map((n) => n.id)
    assert.ok(!topIds.includes('session-b'), 'linked child is not listed at top level')
    assert.ok(a.children.some((c) => c.id === 'session-b'), 'session-b nests under session-a beside its own children')
    // It is still a real workspace session, so it can be renamed / deleted on its own.
    assert.equal(a.children.find((c) => c.id === 'session-b').top, true)
    assert.equal(a.descendants, 4) // kid-1 + kid-2 + grandkid + the linked session-b
  })

  it('links: a linked child of a sub-agent child still nests (deep chain)', () => {
    const data = world()
    const tree = buildTree({ ...data, links: { 'session-c': 'kid-1' } })
    const a = tree[0].top[0]
    const kid1 = a.children.find((c) => c.id === 'kid-1')
    assert.ok(kid1.children.some((c) => c.id === 'session-c'), 'session-c nests beside grandkid')
    const beta = tree.find((w) => w.title === 'Beta')
    assert.deepEqual(beta.top.map((n) => n.id), [], 'session-c left Beta top level')
  })

  it('links: a cycle keeps one edge and drops the closing one, without looping', () => {
    const data = world()
    // session-a -> session-b recorded first is kept; session-b -> session-a would close a cycle.
    const tree = buildTree({ ...data, links: { 'session-a': 'session-b', 'session-b': 'session-a' } })
    const b = tree[0].top.find((n) => n.id === 'session-b')
    const topIds = tree[0].top.map((n) => n.id)
    assert.ok(!topIds.includes('session-a'), 'session-a nested under session-b')
    assert.deepEqual(b.children.map((c) => c.id), ['session-a'])
    // session-a keeps its own sub-agent children below it, so session-b's subtree includes them.
    assert.deepEqual(b.children[0].children.map((c) => c.id), ['kid-2', 'kid-1'])
  })

  it('links: a self-link and a link to a missing parent are ignored', () => {
    const data = world()
    const tree = buildTree({ ...data, links: { 'session-b': 'session-b', 'session-c': 'nope' } })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['session-a', 'session-b'])
    assert.deepEqual(tree.find((w) => w.title === 'Beta').top.map((n) => n.id), ['session-c'])
  })

  it('links: a linked child cannot re-parent a real sub-agent (host parentId wins)', () => {
    const data = world()
    // kid-1 already has a host parent; a link must not move it.
    const tree = buildTree({ ...data, links: { 'kid-1': 'session-b' } })
    const a = tree[0].top.find((n) => n.id === 'session-a')
    const b = tree[0].top.find((n) => n.id === 'session-b')
    assert.ok(a.children.some((c) => c.id === 'kid-1'))
    assert.ok(!b.children.some((c) => c.id === 'kid-1'))
  })

  it('links: filter keeps a matching child even when its branch stays nested', () => {
    const data = world()
    const tree = buildTree({ ...data, links: { 'session-b': 'session-a' }, filter: 'alpha second' })
    assert.equal(tree.length, 1)
    assert.deepEqual(tree[0].top[0].children.map((c) => c.id), ['session-b'])
  })
})

describe('moveCandidates (what the move dialog may offer)', () => {
  it('offers ordinary sessions; never self, never a linked descendant, never a host sub-agent row', () => {
    const data = world()
    const cands = moveCandidates('session-a', data.sessions, { 'session-b': 'session-a' }, [])
    assert.deepEqual(cands.map((c) => c.id), ['session-c'])
  })

  it('excludes the whole linked subtree, not just the direct child', () => {
    const data = world()
    const cands = moveCandidates('session-a', data.sessions, { 'session-b': 'session-a', 'session-c': 'session-b' }, [])
    assert.deepEqual(cands, [])
  })

  it('excludes archived and idle-blank rows, and orders the rest by title', () => {
    const data = world()
    data.sessions.byId['session-z'] = row('session-z', { displayTitle: 'Zeta top' })
    data.sessions.byId['session-blank'] = row('session-blank', { blank: true })
    const cands = moveCandidates('session-a', data.sessions, {}, ['session-c'])
    assert.deepEqual(cands.map((c) => c.title), ['Alpha second', 'Zeta top'])
  })
})

describe('tree order (last active first)', () => {
  it('orders unpinned sessions newest-activity first and re-orders when activity lands', () => {
    const data = world()
    data.sessions.byId['session-b'] = row('session-b', { displayTitle: 'Alpha second', updatedAt: 50 })
    data.sessions.byId['session-a'] = row('session-a', { displayTitle: 'Alpha root', updatedAt: 9 })
    assert.deepEqual(buildTree(data)[0].top.map((n) => n.id), ['session-b', 'session-a'])
    // A message lands in the older session: the row moves to the top by itself.
    data.sessions.byId['session-a'].updatedAt = 60
    assert.deepEqual(buildTree(data)[0].top.map((n) => n.id), ['session-a', 'session-b'])
  })

  it('keeps pinned sessions first even when others were more recently active', () => {
    const data = world()
    data.sessions.byId['session-b'] = row('session-b', { displayTitle: 'Alpha second', updatedAt: 1 })
    data.sessions.byId['session-a'] = row('session-a', { displayTitle: 'Alpha root', updatedAt: 999 })
    const tree = buildTree({ ...data, pinned: ['session-b'] })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['session-b', 'session-a'])
  })
})

describe('branch timestamps (sort and label by the freshest member)', () => {
  it('a node carries activeAt = max of its own and every descendant timestamp', () => {
    const data = world()
    data.sessions.byId.grandkid.updatedAt = 20
    const a = buildTree(data)[0].top[0]
    assert.equal(a.updatedAt, 0)
    assert.equal(a.activeAt, 20)
    // kid-1 (own 5) now outranks kid-2 (own 9), because kid-1's branch holds the activity.
    assert.deepEqual(a.children.map((c) => c.id), ['kid-1', 'kid-2'])
    const leaf = buildTree(data)[0].top.find((n) => n.id === 'session-b')
    assert.equal(leaf.activeAt, leaf.updatedAt, 'a leaf uses its own timestamp')
  })

  it('moving a busy session under an idle parent lifts the whole branch to the top', () => {
    const data = world()
    for (const idle of ['kid-1', 'kid-2', 'grandkid']) data.sessions.byId[idle].updatedAt = 0
    data.sessions.byId['session-a'].updatedAt = 1
    data.sessions.byId['session-b'].updatedAt = 8
    assert.deepEqual(buildTree(data)[0].top.map((n) => n.id), ['session-b', 'session-a'])
    // Move Beta's busy root under Alpha's idle session-a (link = the move).
    data.sessions.byId['session-c'].updatedAt = 70
    const moved = buildTree({ ...data, links: { 'session-c': 'session-b2' } })
    assert.deepEqual(moved[0].top.map((n) => n.id), ['session-b', 'session-a'], 'a link to a non-existent parent changes nothing')
    const tree = buildTree({ ...data, links: { 'session-c': 'session-a' } })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['session-a', 'session-b'], 'session-a now leads with its branch time 70')
    assert.equal(tree[0].top[0].activeAt, 70)
    assert.deepEqual(tree[0].top[0].children.map((c) => c.id), ['session-c', 'kid-1', 'kid-2'], 'the moved-in busy child leads the existing ones')
    assert.equal(tree[1].total, 0, 'the moved session left its old workspace list')
  })

  it('pinned still leads, and the fresh branch order survives a pin', () => {
    const data = world()
    data.sessions.byId.grandkid.updatedAt = 40
    data.sessions.byId['session-b'].updatedAt = 8
    const tree = buildTree({ ...data, pinned: ['session-b'] })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['session-b', 'session-a'])
  })
})

describe('done marks (an answer finished while you were away)', () => {
  it('buildTree flags the ids it is given', () => {
    const tree = buildTree({ ...world(), done: ['session-b'] })
    assert.equal(tree[0].top.find((n) => n.id === 'session-b').done, true)
    assert.equal(tree[0].top.find((n) => n.id === 'session-a').done, false)
  })

  it('sync goes running → idle → marked; opening, re-running or vanishing clears it', () => {
    const one = (extra = {}) => ({ byId: { 'session-x': { id: 'session-x', running: false, ...extra } } })
    doneStore.sync(one({ running: true }))
    assert.equal(doneStore.get().has('session-x'), false, 'still working: nothing to mark')
    doneStore.sync(one())
    assert.equal(doneStore.get().has('session-x'), true, 'running → idle: marked')
    doneStore.sync(one())
    assert.equal(doneStore.get().has('session-x'), true, 'idempotent across repeats')
    doneStore.sync(one({ retainedBy: { mainView: 1 } }))
    assert.equal(doneStore.get().has('session-x'), false, 'opened in the main view: cleared')
    doneStore.sync(one({ running: true }))
    doneStore.sync(one())
    assert.equal(doneStore.get().has('session-x'), true, 'a second finished answer marks again')
    doneStore.sync({ byId: {} })
    assert.equal(doneStore.get().has('session-x'), false, 'a gone session leaves the set')
  })
})

describe('workspace rows (status for the whole folder)', () => {
  it('reports work running somewhere inside, branches included', () => {
    const data = world()
    data.sessions.byId['kid-1'].running = true
    const tree = buildTree(data)
    assert.equal(tree[0].running, true, 'a working sub-agent shows on its workspace row')
    assert.equal(tree[1].running, false, 'the quiet workspace says nothing')
  })

  it('counts finished answers, nesting included', () => {
    const tree = buildTree({ ...world(), done: ['session-b', 'kid-1'] })
    assert.equal(tree[0].doneCount, 2, 'a root and a sub-session both finished unseen')
    assert.equal(tree[1].doneCount, 0)
  })
})

describe('flyout order (attention first)', () => {
  const stage = () => ({
    workspaces: { items: [ws('w1', 'Alpha', ['s-busy', 's-fresh', 's-done', 's-old'])] },
    sessions: {
      byId: {
        's-busy': row('s-busy', { running: true, updatedAt: 1 }),
        's-fresh': row('s-fresh', { updatedAt: 100 }),
        's-done': row('s-done', { updatedAt: 50 }),
        's-old': row('s-old', { updatedAt: 10 }),
      },
    },
  })

  it('the plain order ignores the marks: newest branch first', () => {
    assert.deepEqual(buildTree(stage())[0].top.map((n) => n.id), ['s-fresh', 's-done', 's-old', 's-busy'])
  })

  it('priority puts working first, then a finished answer, then latest', () => {
    const tree = buildTree({ ...stage(), done: ['s-done'], priority: true })
    assert.deepEqual(tree[0].top.map((n) => n.id), ['s-busy', 's-done', 's-fresh', 's-old'])
  })

  it('pinned still leads the flyout', () => {
    const tree = buildTree({ ...stage(), pinned: ['s-old'], priority: true })
    assert.equal(tree[0].top[0].id, 's-old')
  })
})

describe('the happening-now list (sessions that ask to be seen)', () => {
  it('picks working, finished and open sessions out of every tree, attention first', () => {
    const data = world()
    data.sessions.byId['session-c'].running = true // something working in the other workspace
    data.sessions.byId['kid-2'].running = true // nested deep, must still surface
    data.sessions.byId['session-a'].retainedBy = { mainView: 1 } // the one open in the main view
    const tree = buildTree({ ...data, done: ['session-b'] })
    const active = buildActive(tree)
    assert.deepEqual(active.map((n) => n.id), ['kid-2', 'session-c', 'session-b', 'session-a'],
      'working newest first, then finished, then the open one')
    assert.deepEqual(active.map((n) => n.wsTitle), ['Alpha', 'Beta', 'Alpha', 'Alpha'], 'each row says where it lives')
    assert.deepEqual(active.map((n) => n.children.length), [0, 0, 0, 0], 'flat rows, not branches')
    assert.equal(buildActive(buildTree(world())).length, 0, 'a quiet world shows nothing')
  })
})

describe('the pinned list (the starred ones, on the sidebar itself)', () => {
  it('flattens starred sessions from every tree, newest first, archived left out', () => {
    const tree = buildTree({ ...world(), pinned: ['session-b', 'kid-2'] })
    const pinned = buildPinned(tree)
    assert.deepEqual(pinned.map((n) => n.id), ['kid-2', 'session-b'], 'newest activity first, nested rows included')
    assert.deepEqual(pinned.map((n) => n.wsTitle), ['Alpha', 'Alpha'], 'each row says where it lives')
    assert.deepEqual(pinned.map((n) => n.children.length), [0, 0], 'flat rows')
    const archived = buildTree({ ...world(), pinned: ['session-b'], archived: ['session-b'] })
    assert.deepEqual(buildPinned(archived).map((n) => n.id), [], 'an archived pin stays in the archive group')
    assert.deepEqual(buildPinned(buildTree(world())), [], 'nothing starred, nothing listed')
  })
})

describe('the attention glow (requests waiting on you)', () => {
  it('carries the kind onto rows, counts requests per workspace and lifts waiting branches first', () => {
    const tree = buildTree({ ...world(), waiting: { 'session-b': 'approval', 'kid-2': 'question' } })
    assert.equal(tree.find((w) => w.id === 'w1').waitingCount, 2, 'one top-level request and one nested one')
    assert.equal(tree.find((w) => w.id === 'w2').waitingCount, 0, 'a workspace without requests stays quiet')
    const byId = {}
    const collect = (nodes) => { for (const n of nodes) { byId[n.id] = n; collect(n.children) } }
    collect(tree[0].top)
    assert.equal(byId['session-b'].waiting, 'approval')
    assert.equal(byId['session-a'].waiting, '', 'the parent itself is not what waits')
    assert.equal(byId['session-a'].anyWaiting, true, 'but its branch carries the nested request')
    const order = buildTree({ ...world(), waiting: { 'session-b': 'approval' }, priority: true })[0].top.map((n) => n.id)
    assert.deepEqual(order, ['session-b', 'session-a'], 'an open approval overtakes even the busier branch')
  })

  it('surfaces waiting sessions in the happening-now list, ahead of everything else', () => {
    assert.deepEqual(
      buildActive(buildTree({ ...world(), waiting: { 'session-b': 'approval' } })).map((n) => n.id),
      ['session-b'],
    )
    assert.deepEqual(
      buildActive(buildTree({ ...world(), waiting: { 'kid-2': 'question' } })).map((n) => n.id),
      ['session-a', 'kid-2'],
      'a nested request carries its branch up too, and the row itself besides',
    )
  })
})

describe('fork message', () => {
  it('shows the migration hint when the host refuses an unopened source', () => {
    // The test sandbox's t() echoes the key, which proves WHICH branch answered.
    assert.equal(forkMessage({ rpcError: { code: 'session/migration-required' } }), 'error.forkRequiresOpen')
    assert.notEqual(forkMessage(new Error('boom')), 'error.forkRequiresOpen', 'any other failure is reported differently')
  })
})

describe('briefing for an empty sub-session', () => {
  it('names the parent, lists turns and tasks, and tells the child to wait for the request', () => {
    const text = buildBriefing('session-p', 'Plugin work', {
      found: true,
      title: 'Plugin work',
      workingDirectory: 'D:\\proj',
      goal: 'ship it',
      turns: [{ prompt: 'do it', response: 'done' }, { prompt: 'more', response: '' }],
      todos: [{ content: 'docs', status: 'completed' }],
      todosTruncated: 3,
    })
    assert.match(text, /sub-session of the session "Plugin work"/)
    assert.match(text, /Parent session id: session-p/)
    assert.match(text, /Parent workspace folder: D:\\proj/)
    assert.match(text, /Parent goal: ship it/)
    assert.match(text, /1\. User: do it/)
    assert.match(text, /Assistant: done/)
    assert.match(text, /- \[completed\] docs/)
    assert.match(text, /and 3 more/)
    assert.match(text, /wait for the user's request/)
  })

  it('still works when the host has no knowledge: the title from the list is enough', () => {
    const text = buildBriefing('session-p', 'Only title', null)
    assert.match(text, /"Only title"/)
    assert.doesNotMatch(text, /Parent goal:/)
    assert.doesNotMatch(text, /Tasks the parent/)
  })
})

describe('workspaceIdFor', () => {
  it('finds the owning workspace of any top-level id, undefined for unknown ones', () => {
    const data = world()
    assert.equal(workspaceIdFor(data.workspaces, 'session-c'), 'w2')
    assert.equal(workspaceIdFor(data.workspaces, 'nobody'), undefined)
  })
})

describe('string tables', () => {
  const keysOf = (table) => Object.keys(table).sort()
  const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

  it('en, de and zh define exactly the same keys', () => {
    assert.deepEqual(keysOf(dictionaries.de), keysOf(dictionaries.en))
    assert.deepEqual(keysOf(dictionaries.zh), keysOf(dictionaries.en))
  })

  it('no string is empty, and every language uses the same {placeholders} as English', () => {
    for (const [lang, table] of Object.entries(dictionaries)) {
      for (const [key, text] of Object.entries(table)) {
        assert.ok(typeof text === 'string' && text.trim() !== '', `${lang}.${key} is empty`)
        assert.deepEqual(placeholders(text), placeholders(dictionaries.en[key]), `${lang}.${key} placeholders differ from en`)
      }
    }
  })

  it('every key the code looks up exists, and no key is dead', () => {
    const used = new Set([...clientSource.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]))
    const defined = new Set(Object.keys(dictionaries.en))
    assert.deepEqual([...used].filter((k) => !defined.has(k)), [], 'looked up but not defined')
    assert.deepEqual([...defined].filter((k) => !used.has(k)), [], 'defined but never looked up')
  })

  it('the placeholders a call passes are the ones the string declares', () => {
    // t('key', { a, b }) - compare the object's property names with {a} {b} in the English text.
    const calls = [...clientSource.matchAll(/\bt\('([\w.]+)',\s*\{([^}]*)\}/g)]
    assert.ok(calls.length > 5, 'expected several parameterised lookups')
    for (const [, key, args] of calls) {
      const passed = [...args.matchAll(/(?:^|,)\s*(\w+)\s*(?::|,|$)/g)].map((m) => m[1]).sort()
      assert.deepEqual(passed, placeholders(dictionaries.en[key]), `t('${key}') passes ${passed} but the string declares ${placeholders(dictionaries.en[key])}`)
    }
  })
})
