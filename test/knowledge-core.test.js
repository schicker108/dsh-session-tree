import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

import { createKnowledgeSource } from '../knowledge-core.js'

const U = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const A = `session-${U(1)}`

const cacheDir = (home) => path.join(home, 'storages', 'session_projcache', 'sessions')
const writeCache = async (home, id, rows) => {
  const dir = cacheDir(home)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, `${id}.json`), JSON.stringify({ record: { identity: {}, rows } }))
}

let home
let source
before(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'session-tree-knowledge-'))
  source = createKnowledgeSource({ home })
})
after(async () => {
  await rm(home, { recursive: true, force: true })
})

describe('knowledge digest', () => {
  it('is not found for an unknown session and never throws', async () => {
    assert.deepEqual(await source.digest(A), { found: false })
  })

  it('refuses a path-shaped id before touching the disk', async () => {
    await assert.rejects(() => source.digest('../evil'), /not valid/)
  })

  it('an unparseable cache is simply not found', async () => {
    await writeCache(home, A, { title: { val: 'broken' } })
    await writeFile(path.join(cacheDir(home), `${A}.json`), '{ not json')
    assert.deepEqual(await source.digest(A), { found: false })
  })

  it('reads title, folder, goal, outlined turns and todos', async () => {
    await writeCache(home, A, {
      title: { val: 'Plugin work' },
      workingDirectory: { val: 'D:\\proj' },
      goal: { val: { current: 'ship it' } },
      turnOutline: { val: { turns: [{ turn: 1, prompt: 'do it', response: 'done' }, { turn: 2, prompt: 'more', response: '' }] } },
      todos: { val: [{ content: 'docs', status: 'completed' }, { content: 'test', status: 'in_progress' }] },
    })
    assert.deepEqual(await source.digest(A), {
      found: true,
      title: 'Plugin work',
      workingDirectory: 'D:\\proj',
      goal: 'ship it',
      turns: [{ prompt: 'do it', response: 'done' }, { prompt: 'more', response: '' }],
      todos: [{ content: 'docs', status: 'completed' }, { content: 'test', status: 'in_progress' }],
    })
  })

  it('keeps the last 20 turns, flattens whitespace and clips long snippets', async () => {
    const turns = Array.from({ length: 25 }, (_, index) => ({ prompt: `p${index} ${'x'.repeat(500)}`, response: 'y'.repeat(500) }))
    await writeCache(home, A, { title: { val: '' }, turnOutline: { val: { turns } } })
    const result = await source.digest(A)
    assert.equal(result.turns.length, 20)
    assert.equal(result.turns[19].prompt.startsWith('p24 x'), true)
    assert.ok(result.turns[19].prompt.length <= 200, 'prompt clipped')
    assert.ok(result.turns[0].response.length <= 200, 'response clipped')
    assert.deepEqual(result.todos, [])
    assert.equal(result.title, '')
  })

  it('flags todos beyond the cap instead of dropping them silently', async () => {
    await writeCache(home, A, { todos: { val: Array.from({ length: 20 }, (_, index) => ({ content: `t${index}`, status: 'pending' })) } })
    const result = await source.digest(A)
    assert.equal(result.todos.length, 15)
    assert.equal(result.todosTruncated, 5)
  })
})
