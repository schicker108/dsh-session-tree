import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

import { createSessionStore, isSessionId } from '../delete-core.js'

const U = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const top = (n) => `session-${U(n)}`

let home
let projectDir
let store

const exists = async (target) => {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

/** Write a session folder (+ optional cache with a child catalog). */
async function seed({ key, id, children = [], title = null, cache = true }) {
  const folder = path.join(home, 'sessions', key, id)
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'session.v4.jsonl.zstd'), 'log')
  if (!cache) return
  // Real layout: the cache is named by the exact id - `session-<uuid>.json`, but a child's is `<uuid>.json`.
  const file = path.join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({
    version: 7,
    record: {
      rows: {
        title: { ver: 1, seq: 1, val: title },
        subagentCatalog: { ver: 6, seq: 1, val: { head: { values: children.map((childId) => ({ childId, mode: 'continuable' })) } } },
      },
    },
  }))
}

before(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'session-tree-'))
  projectDir = path.join(home, 'project')
  await mkdir(projectDir, { recursive: true })
  await writeFile(path.join(projectDir, 'manifest.json'), '{}')
  store = createSessionStore({ home })
})

after(async () => {
  await rm(home, { recursive: true, force: true })
})

describe('ids', () => {
  it('accepts only session-<uuid> and bare uuids', () => {
    assert.equal(isSessionId(top(1)), true)
    assert.equal(isSessionId(U(1)), true)
    for (const bad of ['', '..', '../x', 'session-', 'session-1', `${top(1)}/..`, `${U(1)}\\x`, `${top(1)} `, null, 5, {}]) {
      assert.equal(isSessionId(bad), false, String(bad))
    }
  })
})

describe('plan', () => {
  it('lists the root, children and grandchildren breadth-first, across workspace folders', async () => {
    await seed({ key: '--A--', id: top(1), children: [U(11), U(12)], title: 'Root' })
    await seed({ key: '--A--', id: U(11), children: [U(111)] })
    await seed({ key: '--B--', id: U(12) }) // a child may live under another key folder
    await seed({ key: '--A--', id: U(111) })
    const planned = await store.plan(top(1))
    assert.deepEqual(planned.sessions.map((s) => s.id), [top(1), U(11), U(12), U(111)])
    assert.deepEqual(planned.sessions.map((s) => s.depth), [0, 1, 1, 2])
    assert.equal(planned.sessions[0].title, 'Root')
    assert.equal(planned.sessions.every((s) => s.hasFolder), true)
    assert.deepEqual(planned.warnings, [])
  })

  it('reads a child from its bare-named cache (<uuid>.json), never from a look-alike session-<uuid>.json', async () => {
    // Real layout, measured on a live DSH: a child's cache is named by its bare id.
    await seed({ key: '--A--', id: top(200), children: [U(201)] })
    await seed({ key: '--A--', id: U(201), children: [U(202)], title: 'child title' })
    await seed({ key: '--A--', id: U(202) })
    await seed({ key: '--A--', id: U(299) })
    const decoy = path.join(home, 'storages', 'session_projcache', 'sessions', `session-${U(201)}.json`)
    await writeFile(decoy, JSON.stringify({ record: { rows: { subagentCatalog: { val: { head: { values: [{ childId: U(299) }] } } } } } }))
    const planned = await store.plan(top(200))
    assert.deepEqual(planned.sessions.map((s) => s.id), [top(200), U(201), U(202)], 'grandchild found through the bare cache; decoy ignored')
    assert.equal(planned.sessions[1].title, 'child title')
    assert.equal(planned.sessions[1].hasCache, true)
    const result = await store.remove(planned)
    assert.deepEqual(result.failed, [])
    assert.equal(await exists(path.join(store.cacheRoot, `${U(201)}.json`)), false, "the child's own cache must be removed")
    assert.equal(await exists(path.join(store.cacheRoot, `${U(202)}.json`)), false)
    assert.equal(await exists(decoy), true, 'a file that is not any planned session cache is left alone')
    assert.notEqual(await store.folderOf(U(299)), null, 'the decoy catalog entry must not have been followed')
  })

  it('survives a cyclic catalog', async () => {
    await seed({ key: '--A--', id: U(21), children: [U(22)] })
    await seed({ key: '--A--', id: U(22), children: [U(21)] })
    const planned = await store.plan(U(21))
    assert.deepEqual(planned.sessions.map((s) => s.id), [U(21), U(22)])
  })

  it('warns when the root has no cache and skips hostile catalog entries', async () => {
    await seed({ key: '--A--', id: top(31), cache: false })
    assert.match((await store.plan(top(31))).warnings[0], /no cache/)
    await seed({ key: '--A--', id: top(32), children: ['../../etc', U(33)] })
    await seed({ key: '--A--', id: U(33) })
    assert.deepEqual((await store.plan(top(32))).sessions.map((s) => s.id), [top(32), U(33)])
  })

  it('rejects a non-session id outright', async () => {
    await assert.rejects(store.plan('../x'), /not a session id/)
  })
})

describe('remove', () => {
  it('removes the whole subtree, folders and caches, and nothing else', async () => {
    await seed({ key: '--A--', id: top(41), children: [U(42)] })
    await seed({ key: '--A--', id: U(42), children: [U(43)] })
    await seed({ key: '--A--', id: U(43) })
    await seed({ key: '--A--', id: top(44) }) // unrelated sibling session
    const planned = await store.plan(top(41))
    const result = await store.remove(planned)
    assert.deepEqual(result.failed, [])
    assert.deepEqual(result.removed.sort(), [top(41), U(42), U(43)].sort())
    for (const id of [top(41), U(42), U(43)]) {
      assert.equal(await store.folderOf(id), null, id)
      assert.equal(await exists(path.join(store.cacheRoot, `${id}.json`)), false, id)
    }
    assert.notEqual(await store.folderOf(top(44)), null, 'sibling session must survive')
    assert.equal(await exists(path.join(projectDir, 'manifest.json')), true, 'project files must survive')
  })

  it('removes leaves first so a failed run can be repeated', async () => {
    await seed({ key: '--A--', id: top(51), children: [U(52)] })
    await seed({ key: '--A--', id: U(52) })
    const planned = await store.plan(top(51))
    const order = []
    const original = planned.sessions.map((s) => s.id)
    const result = await store.remove(planned)
    order.push(...result.removed)
    assert.deepEqual(order, [...original].reverse())
  })

  it('blocks a parent when one of its children cannot be removed', async () => {
    await seed({ key: '--A--', id: top(61), children: [U(62), U(63)] })
    await seed({ key: '--A--', id: U(62) })
    await seed({ key: '--A--', id: U(63) })
    const planned = await store.plan(top(61))
    // Make the U(62) folder layout unexpected by planting a clashing second folder under another key.
    const twin = path.join(home, 'sessions', '--B--', U(62))
    await mkdir(twin, { recursive: true })
    // folderOf returns the first match; removing it succeeds, then the twin is still found => failure.
    const result = await store.remove(planned)
    assert.deepEqual(result.failed.map((f) => f.id), [U(62)])
    assert.deepEqual(result.skipped, [top(61)])
    assert.deepEqual(result.removed, [U(63)])
    assert.notEqual(await store.folderOf(top(61)), null, 'parent (and its catalog) must remain for a retry')
    // Retrying makes progress: the first run removed one of the two folders, so the second
    // run removes the twin and, with every child gone, finally removes the parent.
    const retry = await store.remove(await store.plan(top(61)))
    assert.deepEqual(retry.failed, [])
    // U(63) is reported again as a no-op (the parent's catalog still lists it); order is leaves first.
    assert.deepEqual(retry.removed, [U(63), U(62), top(61)])
    assert.equal(await store.folderOf(top(61)), null)
    assert.equal(await store.folderOf(U(62)), null)
  })

  it('is idempotent for already-missing folders', async () => {
    const planned = { rootId: top(71), sessions: [{ id: top(71), parentId: null, depth: 0, title: null, hasFolder: false, hasCache: false }], warnings: [] }
    const result = await store.remove(planned)
    assert.deepEqual(result, { removed: [top(71)], failed: [], skipped: [] })
  })

  it('leaves the sessions root intact when everything is deleted', async () => {
    assert.equal((await readdir(path.join(home, 'sessions'))).length > 0, true)
  })
})
