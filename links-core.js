/**
 * Link store of @local/session-tree — the plugin's private record of sub-session links.
 *
 * DSH has no durable parent link for ordinary sessions: a forked session is just another
 * top-level session. The plugin keeps the human hierarchy it shows in the tree in one own
 * file under the DSH home:
 *
 *   <home>/session-tree-links.json    { version: 1, links: { <childId>: <parentId> } }
 *
 * One parent per child; self-links and cycles are refused. `add` records a first parent,
 * `move` re-parents (or detaches with a null parent) an existing one.
 * Writes are atomic (temp file + rename). Deleting a session prunes its entries (api.js).
 *
 * Like delete-core.js this is pure Node with a fixture-testable file layout, and it never
 * touches anything except this one file.
 */
import { isSessionId } from './delete-core.js'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const LINKS_FILE_NAME = 'session-tree-links.json'

/**
 * @param {{ home: string }} options `home` is the DSH home directory (`$DSH_HOME`).
 */
export function createLinkStore({ home }) {
  const file = path.join(home, LINKS_FILE_NAME)

  /** @returns {Promise<{ links: Record<string, string>, warnings: string[] }>} empty map when the file does not exist yet. */
  async function load() {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { links: {}, warnings: [] }
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      return { links: {}, warnings: [`${LINKS_FILE_NAME} is unreadable: sub-session links are hidden until it is repaired`] }
    }
    const links = {}
    for (const [childId, parentId] of Object.entries(parsed?.links ?? {})) {
      if (isSessionId(childId) && isSessionId(parentId) && childId !== parentId) links[childId] = parentId
    }
    return { links, warnings: [] }
  }

  /** Atomic write of the whole map. */
  async function save(links) {
    await mkdir(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify({ version: 1, links }, null, 2)}\n`)
    await rename(temp, file)
  }

  /**
   * Record that `childId` is a sub-session of `parentId`.
   * @throws Error with a human-readable reason when the link is refused.
   * @returns the full link map after the change.
   */
  async function add(parentId, childId) {
    if (!isSessionId(parentId) || !isSessionId(childId)) throw new Error('both ids must be session ids')
    if (parentId === childId) throw new Error('a session cannot be its own sub-session')
    const { links } = await load()
    const known = links[childId]
    if (known === parentId) return links // same link recorded twice (a retry): idempotent
    if (known !== undefined) throw new Error('that session is already a sub-session of another one')
    // Walk the parent chain above `parentId`: landing on childId would close a cycle.
    let at = parentId
    const guard = new Set([childId])
    while (at !== undefined) {
      if (guard.has(at)) throw new Error('that link would create a cycle')
      guard.add(at)
      at = links[at]
    }
    links[childId] = parentId
    await save(links)
    return links
  }

  /**
   * Move `childId` to a new parent, or (parentId null) detach it back to top level.
   * Unlike `add` this replaces an already recorded parent — that is the whole point of a move.
   * Detaching a session that has no recorded parent changes nothing and is not an error.
   * @throws Error with a human-readable reason when the move is refused.
   * @returns the full link map after the change.
   */
  async function move(parentId, childId) {
    if (!isSessionId(childId)) throw new Error('the moved session must have a session id')
    const { links } = await load()
    if (parentId === null || parentId === undefined) {
      if (links[childId] === undefined) return links
      delete links[childId]
      await save(links)
      return links
    }
    if (!isSessionId(parentId)) throw new Error('both ids must be session ids')
    if (parentId === childId) throw new Error('a session cannot be its own sub-session')
    // Same cycle walk as add: climbing from parentId must not pass through childId.
    let at = parentId
    const guard = new Set([childId])
    while (at !== undefined) {
      if (guard.has(at)) throw new Error('that move would create a cycle')
      guard.add(at)
      at = links[at]
    }
    links[childId] = parentId
    await save(links)
    return links
  }

  /**
   * Drop every entry that mentions one of `ids` as child or as parent.
   * @returns the removed child ids.
   */
  async function prune(ids) {
    const { links } = await load()
    const gone = new Set(ids)
    const removed = []
    for (const [childId, parentId] of Object.entries(links)) {
      if (!gone.has(childId) && !gone.has(parentId)) continue
      delete links[childId]
      removed.push(childId)
    }
    if (removed.length > 0) await save(links)
    return removed
  }

  /**
   * Merge plugin links into a delete plan: every linked descendant joins the planned
   * subtree (deleting a session takes its sub-sessions with it, as the tree shows them).
   * `store` is a delete-core session store; each newly reached session is planned with it,
   * so a linked child brings its own sub-agent children along.
   * Mutates and returns `planned`.
   */
  async function expandPlanned(planned, store) {
    const { links, warnings } = await load()
    if (warnings.length > 0) planned.warnings.push(...warnings)
    const entries = new Map(planned.sessions.map((entry) => [entry.id, entry]))
    const queue = [...planned.sessions]
    while (queue.length > 0) {
      const parentEntry = queue.shift()
      for (const [childId, linkedParentId] of Object.entries(links)) {
        if (linkedParentId !== parentEntry.id || entries.has(childId)) continue
        const childPlan = await store.plan(childId)
        for (const entry of childPlan.sessions) {
          if (entries.has(entry.id)) continue
          if (entries.size > 1000) throw new Error('too many sessions in one linked subtree')
          if (entry.id === childPlan.rootId) entry.parentId = parentEntry.id
          entry.depth += parentEntry.depth + 1
          entries.set(entry.id, entry)
          queue.push(entry)
        }
      }
    }
    planned.sessions = [...entries.values()]
    return planned
  }

  return { load, add, move, prune, expandPlanned, file }
}
