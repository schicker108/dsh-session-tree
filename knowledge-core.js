/**
 * Knowledge digest of @local/session-tree — what an EMPTY sub-session can learn
 * about its parent without copying its transcript.
 *
 * The parent's durable log is zstd-compressed and not read here (no codec, no need):
 * the derived projection cache already carries what matters — the title, the working
 * directory, an optional goal, a per-turn outline (short prompt/response pairs) and
 * the open todos. This module reads that one cache file and cuts it down to a digest.
 *
 * Like delete-core.js: pure Node, fixture-testable, reads only inside the DSH home,
 * never writes anything.
 */
import { isSessionId } from './delete-core.js'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const MAX_TURNS = 20 // last N outlined turns
const MAX_SNIPPET = 200 // characters per prompt / response snippet
const MAX_TODOS = 15

const clip = (value, max = MAX_SNIPPET) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * @param {{ home: string }} options `home` is the DSH home directory (`$DSH_HOME`).
 */
export function createKnowledgeSource({ home }) {
  const cacheDir = path.join(home, 'storages', 'session_projcache', 'sessions')

  /**
   * Summarise one session from its cache file (`<exact session id>.json`).
   * @returns `{ found: false }` when there is no cache or it cannot be parsed —
   *          the caller falls back to what the browser list already shows.
   */
  async function digest(sessionId) {
    if (!isSessionId(sessionId)) throw new Error('session id is not valid')
    let rows
    try {
      const text = await readFile(path.join(cacheDir, `${sessionId}.json`), 'utf8')
      rows = JSON.parse(text)?.record?.rows
    } catch {
      return { found: false }
    }
    if (!rows || typeof rows !== 'object') return { found: false }
    const outline = rows.turnOutline?.val
    const turns = (Array.isArray(outline?.turns) ? outline.turns : []).slice(-MAX_TURNS)
      .map((turn) => ({ prompt: clip(turn?.prompt), response: clip(turn?.response) }))
      .filter((turn) => turn.prompt !== '' || turn.response !== '')
    const rawTodos = Array.isArray(rows.todos?.val) ? rows.todos.val : []
    const todos = rawTodos.slice(0, MAX_TODOS)
      .map((todo) => ({ content: clip(todo?.content), status: clip(todo?.status, 20) }))
      .filter((todo) => todo.content !== '')
    const result = {
      found: true,
      title: clip(rows.title?.val),
      workingDirectory: clip(rows.workingDirectory?.val),
      goal: clip(rows.goal?.val?.current),
      turns,
      todos,
    }
    // A live open step means the last turn is still in progress — worth saying once.
    if (rawTodos.length > MAX_TODOS) result.todosTruncated = rawTodos.length - MAX_TODOS
    return result
  }

  return { digest, cacheDir }
}
