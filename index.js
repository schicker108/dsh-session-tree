/**
 * Host half of @local/session-tree.
 *
 * Registers five routes on the DSH web server (see api.js for what they do and which rules
 * they enforce): GET /session-tree/plan, POST /session-tree/delete, GET /session-tree/links,
 * POST /session-tree/link and GET /session-tree/knowledge.
 *
 * The tree itself is drawn entirely in the browser from the session and workspace lists the
 * GUI already has, so this half only exists because permanently deleting a session needs
 * file-system and registry access that a browser cannot have, and because an empty
 * sub-session's knowledge of its parent lives in the parent's cache file.
 */
import os from 'node:os'
import path from 'node:path'

import { createApi, DELETE_ROUTE, KNOWLEDGE_ROUTE, LINK_ROUTE, LINKS_ROUTE, PLAN_ROUTE } from './api.js'
import { createSessionStore } from './delete-core.js'
import { createLinkStore } from './links-core.js'
import { createKnowledgeSource } from './knowledge-core.js'

const SWEEP_DELAY_MS = 20_000

/** `ctx.get` refuses services a fiber did not inject; a missing optional service is not an error. */
function optionalService(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

export function apply(ctx) {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const store = createSessionStore({ home })
  const links = createLinkStore({ home })
  const knowledge = createKnowledgeSource({ home })

  ctx.inject(['webServer', 'workspaceRegistry'], (scope) => {
    const webServer = scope.webServer
    if (!webServer || typeof webServer.register !== 'function') return

    const api = createApi({
      store,
      links,
      knowledge,
      getRegistry: () => scope.workspaceRegistry,
      // The same question the shipped Archive action asks before it hides a session.
      activityOf: (sessionId) => scope.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([])),
      getConnection: () => optionalService(scope, 'connection'),
      logger: scope.logger,
    })

    scope.effect(
      () => webServer.register({ kind: 'exact', path: PLAN_ROUTE, handler: api.planHandler }),
      'session-tree: plan route',
    )
    scope.effect(
      () => webServer.register({ kind: 'exact', path: DELETE_ROUTE, handler: api.deleteHandler }),
      'session-tree: delete route',
    )
    scope.effect(
      () => webServer.register({ kind: 'exact', path: LINKS_ROUTE, handler: api.linksHandler }),
      'session-tree: links route',
    )
    scope.effect(
      () => webServer.register({ kind: 'exact', path: LINK_ROUTE, handler: api.linkHandler }),
      'session-tree: link route',
    )
    scope.effect(
      () => webServer.register({ kind: 'exact', path: KNOWLEDGE_ROUTE, handler: api.knowledgeHandler }),
      'session-tree: knowledge route',
    )

    // Once the host has settled, forget archive / pin entries of sessions that exist nowhere any more
    // (the hidden leftovers of earlier deletes, after a restart has cleared the host's memory).
    scope.effect(() => {
      const timer = setTimeout(() => {
        api.sweepDangling().catch((error) => scope.logger?.warn?.('session-tree: startup sweep failed: %s', error))
      }, SWEEP_DELAY_MS)
      timer.unref?.()
      return () => clearTimeout(timer)
    }, 'session-tree: startup sweep')
  })
}
