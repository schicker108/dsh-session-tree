import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { createLinkStore } from '../links-core.js'
import { createSessionStore } from '../delete-core.js'

const U = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const top = (n) => `session-${U(n)}`

const A = top(1)
const B = top(2)
const C = top(3)
const KID = U(9) // a bare sub-agent id (still a valid session id)

let home
let links

before(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'session-tree-links-'))
})
beforeEach(async () => {
  links = createLinkStore({ home })
  await rm(links.file, { force: true })
})
after(async () => {
  await rm(home, { recursive: true, force: true })
})

describe('link store', () => {
  it('loads an empty map before the file exists', async () => {
    assert.deepEqual(await links.load(), { links: {}, warnings: [] })
  })

  it('records a link and returns the full map', async () => {
    const map = await links.add(A, B)
    assert.deepEqual(map, { [B]: A })
    assert.deepEqual((await links.load()).links, { [B]: A })
  })

  it('is idempotent for the same link, and refuses a second parent for a child', async () => {
    await links.add(A, B)
    assert.deepEqual(await links.add(A, B), { [B]: A })
    await assert.rejects(() => links.add(C, B), /already a sub-session/)
  })

  it('refuses a self-link, a bad id and a cycle', async () => {
    await assert.rejects(() => links.add(A, A), /own sub-session/)
    await assert.rejects(() => links.add(A, 'not-an-id'), /session ids/)
    await links.add(A, B)
    await links.add(B, C)
    await assert.rejects(() => links.add(C, A), /cycle/)
  })

  it('writes atomically: the file is always whole, JSON round-trips', async () => {
    await links.add(A, B)
    await links.add(A, C)
    const raw = JSON.parse(await readFile(links.file, 'utf8'))
    assert.equal(raw.version, 1)
    assert.deepEqual(raw.links, { [B]: A, [C]: A })
  })

  it('treats an unreadable file as empty with a warning, never throws', async () => {
    await writeFile(links.file, 'this is not json {')
    const result = await links.load()
    assert.deepEqual(result.links, {})
    assert.equal(result.warnings.length, 1)
  })

  it('drops non-session-id and self entries when loading a hand-edited file', async () => {
    await writeFile(links.file, JSON.stringify({ version: 1, links: { [B]: A, '../etc': A, [A]: A, junk: 'x' } }))
    assert.deepEqual((await links.load()).links, { [B]: A })
  })

  it('prunes entries that mention a removed id as child or parent', async () => {
    await links.add(A, B) // B is a child of A
    await links.add(B, C) // C is a child of B
    const removed = await links.prune([B])
    // B was a child (A>B) and a parent (B>C): both entries mention B, both go.
    assert.deepEqual(removed.sort(), [B, C].sort())
    assert.deepEqual((await links.load()).links, {})
  })

  it('prune with no match leaves the file untouched and returns nothing', async () => {
    await links.add(A, B)
    assert.deepEqual(await links.prune([C]), [])
    assert.deepEqual((await links.load()).links, { [B]: A })
  })
})

describe('move (manual re-parenting)', () => {
  it('re-parents a linked child: the new parent replaces the old one', async () => {
    await links.add(A, B)
    const map = await links.move(C, B)
    assert.deepEqual(map, { [B]: C })
    assert.deepEqual((await links.load()).links, { [B]: C })
  })

  it('moves a top-level session under a parent without a prior link', async () => {
    assert.deepEqual(await links.move(A, B), { [B]: A })
  })

  it('detaches with a null parent; a second detach changes nothing, the moved node keeps its own children', async () => {
    await links.add(A, B)
    await links.add(B, C)
    assert.deepEqual(await links.move(null, B), { [C]: B })
    assert.deepEqual(await links.move(null, B), { [C]: B })
  })

  it('refuses a self-move, bad ids and moving under one of its own descendants', async () => {
    await assert.rejects(() => links.move(A, A), /own sub-session/)
    await assert.rejects(() => links.move(null, 'nope'), /session id/)
    await assert.rejects(() => links.move('not-an-id', B), /session ids/)
    await links.add(A, B)
    await links.add(B, C)
    await assert.rejects(() => links.move(C, A), /move would create a cycle/)
  })
})

describe('expandPlanned (delete follows plugin links)', () => {
  const seed = async (id, children = []) => {
    const folder = path.join(home, 'sessions', '--A--', id)
    await mkdir(folder, { recursive: true })
    await writeFile(path.join(folder, 'session.v4.jsonl.zstd'), 'log')
    const file = path.join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({
      record: { rows: { title: { val: `t-${id.slice(-6)}` }, subagentCatalog: { val: { head: { values: children.map((childId) => ({ childId })) } } } } },
    }))
  }

  let store
  before(async () => { store = createSessionStore({ home }) })
  beforeEach(async () => {
    await rm(path.join(home, 'sessions'), { recursive: true, force: true })
    await rm(path.join(home, 'storages'), { recursive: true, force: true })
  })

  it('adds a linked ordinary session (with its own sub-agent children) to the subtree', async () => {
    await seed(A, [KID])
    await seed(B)
    await seed(KID)
    await links.add(A, B)
    const planned = await links.expandPlanned(await store.plan(A), store)
    const ids = planned.sessions.map((s) => s.id)
    assert.deepEqual(new Set(ids), new Set([A, KID, B]))
    // The linked child is recorded as a child of A for the leaves-first removal order.
    assert.equal(planned.sessions.find((s) => s.id === B).parentId, A)
  })

  it('nests a linked chain A>B>C, parents before children, depth counting the link', async () => {
    await seed(A)
    await seed(B)
    await seed(C)
    await links.add(A, B)
    await links.add(B, C)
    const planned = await links.expandPlanned(await store.plan(A), store)
    const at = new Map(planned.sessions.map((s, i) => [s.id, i]))
    assert.ok(at.get(A) < at.get(B), 'A before B')
    assert.ok(at.get(B) < at.get(C), 'B before C')
    assert.equal(planned.sessions.find((s) => s.id === C).depth, 2)
  })
})
