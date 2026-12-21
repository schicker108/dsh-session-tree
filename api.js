/**
 * HTTP + registry half of @local/session-tree. Every host dependency is injected, so the
 * safety rules (who may call, what is refused, in which order things happen) are unit-testable.
 *
 *   GET  /session-tree/plan?sessionId=…   what a delete would remove (read-only)
 *   POST /session-tree/delete             { sessionId, stopActivity? } — irreversible
 *   GET  /session-tree/links              the plugin's sub-session links (read-only)
 *   POST /session-tree/link               { parentId, childId, move? } — record or move a sub-session link
 *   GET  /session-tree/knowledge?sessionId=…  a read-only digest of a session (for empty sub-sessions)
 *
 * Delete order: refuse while anything runs (unless the caller asked to stop it) →
 * remove folders + caches, leaves first → update the workspace registry through its own
 * methods (never by editing workspace.json) → refresh the registry's header index.
 */
import { isSessionId } from './delete-core.js'

export const PLAN_ROUTE = '/session-tree/plan'
export const DELETE_ROUTE = '/session-tree/delete'
export const LINKS_ROUTE = '/session-tree/links'
export const LINK_ROUTE = '/session-tree/link'
export const KNOWLEDGE_ROUTE = '/session-tree/knowledge'
/** A non-simple request header: browsers will not send it cross-origin without a preflight we never answer. */
export const INTENT_HEADER = 'x-session-tree-intent'
export const INTENT_VALUE = 'delete'
export const LINK_INTENT_VALUE = 'link'
const MAX_BODY_BYTES = 4096
const SETTLE_POLLS = 12
const SETTLE_DELAY_MS = 250

const header = (req, name) => {
  const value = req?.headers?.[name]
  return Array.isArray(value) ? value[0] : value
}

const isLoopback = (address) => {
  const value = String(address || '').toLowerCase().replace(/^\[|\]$/g, '')
  return value === '' || value === 'localhost' || value === '::1' || value.startsWith('127.') || value.startsWith('::ffff:127.')
}

export function writeJson(res, code, body) {
  try {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  } catch {
    /* socket already closed */
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'))
        req.destroy?.()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./delete-core.js').createSessionStore>} deps.store
 * @param {() => any} deps.getRegistry                 the workspaceRegistry service, or undefined
 * @param {(sessionId: string) => Promise<any[]>} deps.activityOf   running work for a session ([] = idle)
 * @param {() => any} [deps.getConnection]             the `connection` service (request trust)
 * @param {ReturnType<typeof import('./links-core.js').createLinkStore>} [deps.links]  sub-session links; absent = the link routes refuse
 * @param {ReturnType<typeof import('./knowledge-core.js').createKnowledgeSource>} [deps.knowledge]  read-only session digests
 * @param {{ info?: Function, warn?: Function }} [deps.logger]
 * @param {(ms: number) => Promise<void>} [deps.sleep]
 */
export function createApi({ store, getRegistry, activityOf, getConnection = () => undefined, links = null, knowledge = null, logger = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const warn = (...args) => logger.warn?.(...args)
  const info = (...args) => logger.info?.(...args)

  /** Same gate the other plugins use, plus loopback / cross-site fallbacks. */
  const rejection = (req) => {
    const connection = getConnection()
    if (connection && typeof connection.requestRejection === 'function') {
      try {
        const status = connection.requestRejection(req)
        return status === undefined ? null : { status, error: status === 401 ? 'Authentication required' : 'Forbidden' }
      } catch {
        return { status: 403, error: 'Forbidden' }
      }
    }
    if (header(req, 'sec-fetch-site') === 'cross-site') return { status: 403, error: 'Forbidden' }
    if (!isLoopback(req?.socket?.remoteAddress)) return { status: 403, error: 'Forbidden' }
    return null
  }

  /** Extra rules for the destructive calls; `intent` says which header value they carry. */
  const mutationRejection = (req, intent = INTENT_VALUE) => {
    if (header(req, INTENT_HEADER) !== intent) return { status: 403, error: 'Missing intent header' }
    if (!/^application\/json\b/i.test(String(header(req, 'content-type') || ''))) return { status: 415, error: 'JSON body required' }
    const origin = header(req, 'origin')
    if (origin !== undefined) {
      let host = null
      try {
        host = new URL(origin).host
      } catch {
        /* malformed origin falls through to refusal */
      }
      if (host === null || host !== header(req, 'host')) return { status: 403, error: 'Cross-origin request refused' }
    }
    return null
  }

  const kindsOf = (activity) => [...new Set((activity || []).map((item) => String(item?.kind ?? 'work')))]

  /** Activity per session; any failure to find out counts as "active" (fail closed). */
  async function activityMap(planned) {
    const map = new Map()
    for (const entry of planned.sessions) {
      try {
        const activity = await activityOf(entry.id)
        map.set(entry.id, kindsOf(activity))
      } catch (error) {
        warn('session-tree: activity check failed for %s: %s', entry.id, error)
        map.set(entry.id, ['unknown'])
      }
    }
    return map
  }

  const describe = (planned, activity) => ({
    rootId: planned.rootId,
    warnings: planned.warnings,
    sessions: planned.sessions.map((entry) => ({ ...entry, active: activity.get(entry.id) ?? [] })),
  })

  async function planHandler(req, res) {
    if (String(req?.method || 'GET').toUpperCase() !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET only' })
    const denied = rejection(req)
    if (denied) return writeJson(res, denied.status, { ok: false, error: denied.error })
    let sessionId
    try {
      sessionId = new URL(String(req.url || ''), 'http://local').searchParams.get('sessionId')
    } catch {
      sessionId = null
    }
    if (!isSessionId(sessionId)) return writeJson(res, 400, { ok: false, error: 'invalid sessionId' })
    try {
      let planned = await store.plan(sessionId)
      if (links) planned = await links.expandPlanned(planned, store)
      return writeJson(res, 200, { ok: true, plan: describe(planned, await activityMap(planned)) })
    } catch (error) {
      return writeJson(res, 500, { ok: false, error: String(error?.message || error) })
    }
  }

  /** Update the workspace registry for ids whose files are gone. Best effort per id, never throws. */
  async function cleanRegistry(removedIds) {
    const registry = getRegistry()
    const detached = []
    const hidden = []
    if (!registry) return { detached, hidden, error: 'workspace registry unavailable' }
    // Refresh first: the "is it still listed?" check below reads this index, and it would still
    // contain the headers of the sessions we just removed.
    try {
      if (typeof registry.replaceHeaderIndex === 'function' && typeof registry.listStoredHeaders === 'function') {
        await registry.replaceHeaderIndex(await registry.listStoredHeaders())
      }
    } catch (error) {
      warn('session-tree: header index refresh failed: %s', error)
    }
    for (const id of removedIds) {
      try {
        for (const entity of registry.list?.() ?? []) {
          if (typeof entity.detachSession === 'function') await entity.detachSession(id)
        }
        await registry.unpinSession?.(id)
        // The host keeps sessions that were created or opened during THIS run in memory and keeps
        // listing them after their files are gone ("Ungrouped" ghosts). It has no way to forget one,
        // but it hides archived sessions - so a leftover top-level session is archived instead of
        // un-archived. The startup sweep removes that entry once the host has restarted.
        if (id.startsWith('session-') && (await isStillListed(registry, id))) {
          await registry.archiveSession?.(id, { stopActivity: true })
          hidden.push(id)
        } else {
          await registry.unarchiveSession?.(id)
        }
        detached.push(id)
      } catch (error) {
        warn('session-tree: registry cleanup for %s failed: %s', id, error)
      }
    }
    return { detached, hidden }
  }

  /**
   * Whether the host still lists this session although its files are gone.
   * @param fallback answer when the host cannot tell: the delete path says "no" (clean up as before),
   *   the sweep says "yes" (never drop an entry on a guess).
   */
  async function isStillListed(registry, id, fallback = false) {
    if (typeof registry.sessionKnown !== 'function') return fallback
    try {
      return (await registry.sessionKnown(id)) === true
    } catch (error) {
      warn('session-tree: could not tell whether %s is still listed: %s', id, error)
      return fallback
    }
  }

  /**
   * Drop archived / pinned entries of sessions that no longer exist anywhere: not on disk and not
   * listed by the host. Runs once after startup, when the host's in-memory leftovers are gone.
   * @returns the ids that were cleaned up.
   */
  async function sweepDangling() {
    const registry = getRegistry()
    const cleaned = []
    if (!registry) return cleaned
    const ids = new Set([...(registry.archivedSessionIds ?? []), ...(registry.pinnedSessionIds ?? [])])
    for (const id of ids) {
      try {
        if (!isSessionId(id)) continue
        if ((await store.folderOf(id)) !== null) continue // still on disk
        if (await isStillListed(registry, id, true)) continue // the host still has it (or cannot tell)
        await registry.unpinSession?.(id)
        await registry.unarchiveSession?.(id)
        cleaned.push(id)
      } catch (error) {
        warn('session-tree: sweep of %s failed: %s', id, error)
      }
    }
    if (cleaned.length > 0) info('session-tree: removed %d dangling archive/pin entries', cleaned.length)
    return cleaned
  }

  /** Stop running work for a subtree and wait until it is really idle. */
  async function stopAndSettle(planned, active) {
    const registry = getRegistry()
    if (!registry) return false
    try {
      // Archiving first writes the durable gate every wake-up reads, so stopped work cannot restart.
      // Only top-level sessions (`session-<uuid>`) are registry members; child sessions are not.
      const isTopLevel = planned.rootId.startsWith('session-')
      if (isTopLevel) await registry.archiveSession?.(planned.rootId, { stopActivity: true })
      for (const id of active) {
        if (id !== planned.rootId) await registry.stopSessionActivity?.(id)
      }
    } catch (error) {
      warn('session-tree: stopping %s failed: %s', planned.rootId, error)
    }
    for (let attempt = 0; attempt < SETTLE_POLLS; attempt += 1) {
      const now = await activityMap(planned)
      if ([...now.values()].every((kinds) => kinds.length === 0)) return true
      await sleep(SETTLE_DELAY_MS)
    }
    return false
  }

  let queue = Promise.resolve()
  /** One delete at a time: two overlapping subtree deletes must not race each other. */
  const serialized = (task) => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  async function deleteHandler(req, res) {
    if (String(req?.method || '').toUpperCase() !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST only' })
    const denied = rejection(req) || mutationRejection(req)
    if (denied) return writeJson(res, denied.status, { ok: false, error: denied.error })

    let body
    try {
      body = JSON.parse(await readBody(req))
    } catch (error) {
      return writeJson(res, 400, { ok: false, error: `invalid request: ${String(error?.message || error)}` })
    }
    const sessionId = body?.sessionId
    if (!isSessionId(sessionId)) return writeJson(res, 400, { ok: false, error: 'invalid sessionId' })
    const stopActivity = body?.stopActivity === true

    return serialized(async () => {
      try {
        let planned = await store.plan(sessionId)
        const root = planned.sessions[0]
        if (!root.hasFolder && !root.hasCache) return writeJson(res, 404, { ok: false, error: 'unknown session' })
        // Linked sub-sessions (the plugin's own hierarchy) belong to this subtree.
        if (links) planned = await links.expandPlanned(planned, store)

        let activity = await activityMap(planned)
        let active = [...activity].filter(([, kinds]) => kinds.length > 0)
        if (active.length > 0) {
          if (!stopActivity) {
            return writeJson(res, 409, { ok: false, error: 'active', active: active.map(([id, kinds]) => ({ id, kinds })) })
          }
          const settled = await stopAndSettle(planned, active.map(([id]) => id))
          if (!settled) {
            // Undo the archive we wrote so a failed attempt leaves the session as it was.
            try {
              await getRegistry()?.unarchiveSession?.(planned.rootId)
            } catch (error) {
              warn('session-tree: could not restore %s after a failed stop: %s', planned.rootId, error)
            }
            activity = await activityMap(planned)
            active = [...activity].filter(([, kinds]) => kinds.length > 0)
            return writeJson(res, 409, { ok: false, error: 'still-active', active: active.map(([id, kinds]) => ({ id, kinds })) })
          }
        }

        const result = await store.remove(planned)
        const registry = await cleanRegistry(result.removed)
        // Forget every recorded link that mentioned a session we just removed.
        if (links) {
          try {
            await links.prune(result.removed)
          } catch (error) {
            warn('session-tree: link cleanup after delete failed: %s', error)
          }
        }
        info('session-tree: deleted %d session(s) under %s; %d failed', result.removed.length, sessionId, result.failed.length)
        const ok = result.failed.length === 0
        return writeJson(res, ok ? 200 : 500, { ok, ...result, registry, warnings: planned.warnings })
      } catch (error) {
        warn('session-tree: delete of %s failed: %s', sessionId, error)
        return writeJson(res, 500, { ok: false, error: String(error?.message || error) })
      }
    })
  }

  /** GET /session-tree/links — the recorded sub-session map ({ childId: parentId }). */
  async function linksHandler(req, res) {
    if (String(req?.method || 'GET').toUpperCase() !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET only' })
    const denied = rejection(req)
    if (denied) return writeJson(res, denied.status, { ok: false, error: denied.error })
    if (!links) return writeJson(res, 200, { ok: true, links: {} })
    try {
      const { links: map, warnings } = await links.load()
      return writeJson(res, 200, { ok: true, links: map, warnings })
    } catch (error) {
      return writeJson(res, 500, { ok: false, error: String(error?.message || error) })
    }
  }

  /** POST /session-tree/link — record or move one sub-session link (gates like the delete call). */
  async function linkHandler(req, res) {
    if (String(req?.method || '').toUpperCase() !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST only' })
    const denied = rejection(req) || mutationRejection(req, LINK_INTENT_VALUE)
    if (denied) return writeJson(res, denied.status, { ok: false, error: denied.error })
    if (!links) return writeJson(res, 503, { ok: false, error: 'links are not available' })
    let body
    try {
      body = JSON.parse(await readBody(req))
    } catch (error) {
      return writeJson(res, 400, { ok: false, error: `invalid request: ${String(error?.message || error)}` })
    }
    const moving = body?.move === true
    try {
      // move:true re-parents (or detaches, parentId null); without it this is the add used by fork.
      const map = moving
        ? await links.move(body.parentId === undefined ? null : body.parentId, body.childId)
        : await links.add(body?.parentId, body?.childId)
      info('session-tree: %s %s -> %s', moving ? 'moved' : 'linked', body.childId, body.parentId ?? '(top level)')
      return writeJson(res, 200, { ok: true, links: map })
    } catch (error) {
      return writeJson(res, 400, { ok: false, error: String(error?.message || error) })
    }
  }

  /** GET /session-tree/knowledge?sessionId=… — what an empty sub-session may know about this session. */
  async function knowledgeHandler(req, res) {
    if (String(req?.method || 'GET').toUpperCase() !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET only' })
    const denied = rejection(req)
    if (denied) return writeJson(res, denied.status, { ok: false, error: denied.error })
    if (!knowledge) return writeJson(res, 503, { ok: false, error: 'knowledge is not available' })
    let sessionId = null
    try {
      sessionId = new URL(String(req?.url || ''), 'http://localhost').searchParams.get('sessionId')
    } catch {
      /* malformed url: falls through to the refusal below */
    }
    if (!isSessionId(sessionId)) return writeJson(res, 400, { ok: false, error: 'a validated sessionId is required' })
    try {
      const digest = await knowledge.digest(sessionId)
      if (!digest.found) return writeJson(res, 404, { ok: false, error: 'no cached state for that session' })
      return writeJson(res, 200, { ok: true, knowledge: digest })
    } catch (error) {
      return writeJson(res, 500, { ok: false, error: String(error?.message || error) })
    }
  }

  return { planHandler, deleteHandler, linksHandler, linkHandler, knowledgeHandler, sweepDangling }
}
