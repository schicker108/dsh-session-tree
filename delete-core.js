/**
 * File-system half of @local/session-tree: find a session's subtree and remove it.
 *
 * Pure Node (no DSH imports) so it can be tested against a fixture directory.
 * It knows the on-disk layout of `$DSH_HOME` and nothing about workspaces: a session is
 * located by scanning every workspace-key folder under `sessions/`, so workspaces added
 * later need no change here.
 *
 *   <home>/sessions/<workspace-key>/<session-folder>/session.v4.jsonl.zstd   the log
 *   <home>/storages/session_projcache/sessions/<session id>.json               derived cache
 *
 * Top-level sessions use the id `session-<uuid>`; sub-agent (child) sessions use the bare
 * `<uuid>`. The id is both the folder name and the cache file name (`<id>.json`), so a child's
 * cache is `<uuid>.json` - NOT `session-<uuid>.json`. A parent lists its children in its cache
 * file at `rows.subagentCatalog.val.head.values[].childId`.
 *
 * What this module never touches: the workspace's own project directory.
 */
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ID_PATTERN = new RegExp(`^(?:session-)?${UUID}$`, 'i')

/** Guards against a corrupt catalog that loops or fans out absurdly. */
const MAX_DEPTH = 16
const MAX_SESSIONS = 500

/** True only for `session-<uuid>` or a bare `<uuid>` — nothing that could carry a path. */
export const isSessionId = (value) => typeof value === 'string' && ID_PATTERN.test(value)

/** Throw unless `target` is strictly inside `root` (never `root` itself, never above it). */
function assertInside(root, target) {
  const relative = path.relative(root, target)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`refusing to touch a path outside ${root}: ${target}`)
  }
}

const isMissing = (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR'

/**
 * @param {{ home: string }} options `home` is the DSH home directory (`$DSH_HOME`).
 */
export function createSessionStore({ home }) {
  const sessionsRoot = path.join(home, 'sessions')
  const cacheRoot = path.join(home, 'storages', 'session_projcache', 'sessions')

  /** A session's cache file is named by its exact id: `session-<uuid>.json` (top level) or `<uuid>.json` (child). */
  const cacheFileOf = (id) => path.join(cacheRoot, `${id}.json`)

  async function workspaceKeys() {
    try {
      const entries = await readdir(sessionsRoot, { withFileTypes: true })
      return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }

  /** The folder holding session `id`, or null. The name must match exactly. */
  async function folderOf(id) {
    for (const key of await workspaceKeys()) {
      const candidate = path.join(sessionsRoot, key, id)
      try {
        if ((await stat(candidate)).isDirectory()) return candidate
      } catch (error) {
        if (!isMissing(error)) throw error
      }
    }
    return null
  }

  /** Parsed cache file; `null` when absent, `undefined` when present but unreadable. */
  async function readCache(id) {
    let text
    try {
      text = await readFile(cacheFileOf(id), 'utf8')
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }

  const childIdsOf = (cache) => {
    const values = cache?.record?.rows?.subagentCatalog?.val?.head?.values
    if (!Array.isArray(values)) return []
    const ids = []
    for (const entry of values) {
      if (isSessionId(entry?.childId) && !ids.includes(entry.childId)) ids.push(entry.childId)
    }
    return ids
  }

  const titleOf = (cache) => {
    const title = cache?.record?.rows?.title?.val
    return typeof title === 'string' && title !== '' ? title : null
  }

  /**
   * The session and every descendant, breadth-first, root first.
   * @returns {{ rootId: string, sessions: Array<{id: string, parentId: string|null, depth: number, title: string|null, hasFolder: boolean, hasCache: boolean}>, warnings: string[] }}
   */
  async function plan(rootId) {
    if (!isSessionId(rootId)) throw new Error('not a session id')
    const warnings = []
    const sessions = []
    const seen = new Set()
    let frontier = [{ id: rootId, parentId: null }]
    for (let depth = 0; frontier.length > 0; depth += 1) {
      if (depth > MAX_DEPTH) {
        warnings.push(`stopped at depth ${MAX_DEPTH}: the session catalog looks cyclic`)
        break
      }
      const next = []
      for (const { id, parentId } of frontier) {
        if (seen.has(id)) continue
        seen.add(id)
        if (seen.size > MAX_SESSIONS) throw new Error(`more than ${MAX_SESSIONS} sessions in one subtree`)
        const cache = await readCache(id)
        if (cache === undefined) warnings.push(`cache of ${id} is unreadable: its children cannot be listed`)
        else if (cache === null && id === rootId) warnings.push(`no cache for ${id}: its children cannot be listed`)
        sessions.push({
          id,
          parentId,
          depth,
          title: titleOf(cache),
          hasFolder: (await folderOf(id)) !== null,
          hasCache: cache !== null,
        })
        for (const childId of childIdsOf(cache)) next.push({ id: childId, parentId: id })
      }
      frontier = next
    }
    return { rootId, sessions, warnings }
  }

  /**
   * Remove the folders and cache files of a planned subtree, leaves first, so a parent's
   * catalog survives until every child is gone and a failed run can simply be repeated.
   * A parent is skipped when one of its children could not be removed.
   * @returns {{ removed: string[], failed: Array<{id: string, error: string}>, skipped: string[] }}
   */
  async function remove(planned) {
    const parentOf = new Map(planned.sessions.map((entry) => [entry.id, entry.parentId]))
    const removed = []
    const failed = []
    const skipped = []
    const blocked = new Set()
    for (const entry of [...planned.sessions].reverse()) {
      if (blocked.has(entry.id)) {
        skipped.push(entry.id)
        const parent = parentOf.get(entry.id)
        if (parent) blocked.add(parent)
        continue
      }
      try {
        const folder = await folderOf(entry.id)
        if (folder !== null) {
          assertInside(sessionsRoot, folder)
          if (path.basename(folder) !== entry.id || path.relative(sessionsRoot, folder).split(path.sep).length !== 2) {
            throw new Error(`unexpected session folder layout: ${folder}`)
          }
          await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
          if ((await folderOf(entry.id)) !== null) throw new Error('folder still present after removal')
        }
        const cacheFile = cacheFileOf(entry.id)
        assertInside(cacheRoot, cacheFile)
        await rm(cacheFile, { force: true, maxRetries: 3, retryDelay: 100 })
        removed.push(entry.id)
      } catch (error) {
        failed.push({ id: entry.id, error: String(error?.message || error) })
        const parent = parentOf.get(entry.id)
        if (parent) blocked.add(parent)
      }
    }
    return { removed, failed, skipped }
  }

  /**
   * A read-only description of what is on disk, for the `doctor` command and for support: whether the folders this
   * module relies on exist and whether sessions and caches line up the way it expects.
   */
  async function layout() {
    const isDirectory = async (target) => {
      try {
        return (await stat(target)).isDirectory()
      } catch (error) {
        if (isMissing(error)) return false
        throw error
      }
    }
    const result = {
      home,
      sessionsRoot,
      cacheRoot,
      sessionsRootExists: await isDirectory(sessionsRoot),
      cacheRootExists: await isDirectory(cacheRoot),
      workspaceFolders: 0,
      topLevelSessions: 0,
      subSessions: 0,
      cacheFiles: 0,
      foldersWithoutCache: 0,
      cachesWithoutFolder: 0,
      unexpectedFolderNames: 0,
    }
    const folders = new Set()
    for (const key of await workspaceKeys()) {
      result.workspaceFolders += 1
      for (const entry of await readdir(path.join(sessionsRoot, key), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        if (!isSessionId(entry.name)) result.unexpectedFolderNames += 1
        else if (entry.name.startsWith('session-')) result.topLevelSessions += 1
        else result.subSessions += 1
        folders.add(entry.name)
      }
    }
    const caches = new Set()
    if (result.cacheRootExists) {
      for (const entry of await readdir(cacheRoot, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.json')) caches.add(entry.name.slice(0, -'.json'.length))
      }
    }
    result.cacheFiles = caches.size
    for (const name of folders) if (!caches.has(name)) result.foldersWithoutCache += 1
    for (const name of caches) if (!folders.has(name)) result.cachesWithoutFolder += 1
    return result
  }

  return { plan, remove, layout, folderOf, sessionsRoot, cacheRoot }
}
