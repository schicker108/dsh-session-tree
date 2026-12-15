import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { before, describe, it } from 'node:test'
import vm from 'node:vm'

let buildTree

before(async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  const storage = new Map()
  const sandbox = {
    window: {
      __ModuleLoader__: { load: (def) => { definition = def } },
      localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    },
  }
  vm.runInNewContext(source, sandbox)
  const stubReact = { createElement: () => null, useCallback: () => null, useEffect: () => null, useMemo: () => null, useRef: () => null, useState: () => null, useSyncExternalStore: () => null }
  const module = definition.factory((name) => (name === 'react' ? stubReact : {}))
  // The builder runs in a vm realm, so its arrays have a foreign prototype; a JSON round trip
  // hands the assertions plain same-realm values.
  buildTree = (input) => JSON.parse(JSON.stringify(module.__test.buildTree(input)))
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
})
