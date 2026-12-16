/**
 * Client half of @local/session-tree.
 *
 *  1. A "Session tree" panel in the sidebar: workspaces â†’ sessions â†’ sub-sessions, built live
 *     from the workspace and session lists the GUI already holds (nothing is hard-coded, so
 *     workspaces you add later appear by themselves).
 *  2. "Delete permanentlyâ€¦" in the shipped session menu (right-click and the "â€¦" button) and in
 *     the tree's own right-click menu.
 *  3. One confirmation dialog for both, which asks the host what would be removed first.
 *
 * Permanent deletion is done by the host half (index.js / api.js); this file only asks.
 */
window.__ModuleLoader__.load({
  id: '@local/session-tree',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const P = require('@deepseek-ai/dsh-client-ui-primitives')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = React

    const NS = 'sessionTree'
    const PANEL_ID = 'session-tree'
    const PLAN_URL = '/session-tree/plan'
    const DELETE_URL = '/session-tree/delete'
    const UI_KEY = 'session-tree.ui.v1'
    const LIST_LIMIT = 8

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ dictionaries â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const en = {
      panel: 'Session tree',
      'page.title': 'Workspaces and sessions',
      'page.hint': 'Right-click a session to delete it permanently.',
      'search.placeholder': 'Filter sessionsâ€¦',
      'state.loading': 'Loading sessionsâ€¦',
      'state.noWorkspaces': 'No workspaces yet.',
      'state.noSessions': 'No sessions in this workspace.',
      'state.noMatches': 'No sessions match the filter.',
      'workspace.count': '{count} sessions',
      'archived.heading': 'Archived ({count})',
      'row.running': 'Running',
      'row.pinned': 'Pinned',
      'row.sub': '{count} sub-sessions',
      'row.expand': 'Expand',
      'row.collapse': 'Collapse',
      'row.delete': 'Delete permanentlyâ€¦',
      'menu.open': 'Open',
      'menu.delete': 'Delete permanentlyâ€¦',
      'dialog.title': 'Delete session permanently?',
      'dialog.close': 'Close',
      'dialog.loading': 'Checking what would be deletedâ€¦',
      'dialog.intro': 'You are about to permanently delete â€œ{title}â€.',
      'dialog.subOne': 'This also deletes 1 sub-session.',
      'dialog.subMany': 'This also deletes {count} sub-sessions.',
      'dialog.more': 'â€¦and {count} more',
      'dialog.irreversible': 'This cannot be undone. Files these sessions created in the workspace are not touched.',
      'dialog.active': 'Work is still running in {count} of these sessions. It will be stopped first.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete permanently',
      'dialog.confirmStop': 'Stop and delete',
      'dialog.deleting': 'Deletingâ€¦',
      'dialog.done': 'Deleted {count} session(s).',
      'dialog.ok': 'Done',
      'error.plan': 'Could not read the session details: {message}',
      'error.generic': 'Could not delete: {message}',
      'error.partial': 'Deleted {done}, but {failed} could not be removed ({message}). Try again.',
      'error.stillActive': 'Running work could not be stopped. Stop it in the session and try again.',
      'error.unreachable': 'The delete service is not reachable. Is the plugin loaded on the host?',
    }
    const de = {
      panel: 'Sitzungsbaum',
      'page.title': 'Workspaces und Sitzungen',
      'page.hint': 'Rechtsklick auf eine Sitzung, um sie endgÃ¼ltig zu lÃ¶schen.',
      'search.placeholder': 'Sitzungen filternâ€¦',
      'state.loading': 'Sitzungen werden geladenâ€¦',
      'state.noWorkspaces': 'Noch keine Workspaces.',
      'state.noSessions': 'Keine Sitzungen in diesem Workspace.',
      'state.noMatches': 'Keine Sitzung passt zum Filter.',
      'workspace.count': '{count} Sitzungen',
      'archived.heading': 'Archiviert ({count})',
      'row.running': 'LÃ¤uft',
      'row.pinned': 'Angeheftet',
      'row.sub': '{count} Untersitzungen',
      'row.expand': 'Aufklappen',
      'row.collapse': 'Zuklappen',
      'row.delete': 'EndgÃ¼ltig lÃ¶schenâ€¦',
      'menu.open': 'Ã–ffnen',
      'menu.delete': 'EndgÃ¼ltig lÃ¶schenâ€¦',
      'dialog.title': 'Sitzung endgÃ¼ltig lÃ¶schen?',
      'dialog.close': 'SchlieÃŸen',
      'dialog.loading': 'Es wird geprÃ¼ft, was gelÃ¶scht wÃ¼rdeâ€¦',
      'dialog.intro': 'Du bist dabei, â€ž{title}â€œ endgÃ¼ltig zu lÃ¶schen.',
      'dialog.subOne': 'Damit wird auch 1 Untersitzung gelÃ¶scht.',
      'dialog.subMany': 'Damit werden auch {count} Untersitzungen gelÃ¶scht.',
      'dialog.more': 'â€¦und {count} weitere',
      'dialog.irreversible': 'Das lÃ¤sst sich nicht rÃ¼ckgÃ¤ngig machen. Dateien, die diese Sitzungen im Workspace erstellt haben, bleiben unberÃ¼hrt.',
      'dialog.active': 'In {count} dieser Sitzungen lÃ¤uft noch Arbeit. Sie wird zuerst gestoppt.',
      'dialog.cancel': 'Abbrechen',
      'dialog.confirm': 'EndgÃ¼ltig lÃ¶schen',
      'dialog.confirmStop': 'Stoppen und lÃ¶schen',
      'dialog.deleting': 'Wird gelÃ¶schtâ€¦',
      'dialog.done': '{count} Sitzung(en) gelÃ¶scht.',
      'dialog.ok': 'Fertig',
      'error.plan': 'Die Sitzungsdetails konnten nicht gelesen werden: {message}',
      'error.generic': 'LÃ¶schen fehlgeschlagen: {message}',
      'error.partial': '{done} gelÃ¶scht, aber {failed} konnten nicht entfernt werden ({message}). Bitte erneut versuchen.',
      'error.stillActive': 'Laufende Arbeit konnte nicht gestoppt werden. Stoppe sie in der Sitzung und versuche es erneut.',
      'error.unreachable': 'Der LÃ¶schdienst ist nicht erreichbar. Ist das Plugin auf dem Host geladen?',
    }
    const zh = {
      panel: 'ä¼šè¯æ ‘',
      'page.title': 'å·¥ä½œåŒºä¸Žä¼šè¯',
      'page.hint': 'å³é”®ç‚¹å‡»ä¼šè¯å³å¯æ°¸ä¹…åˆ é™¤ã€‚',
      'search.placeholder': 'ç­›é€‰ä¼šè¯â€¦',
      'state.loading': 'æ­£åœ¨åŠ è½½ä¼šè¯â€¦',
      'state.noWorkspaces': 'è¿˜æ²¡æœ‰å·¥ä½œåŒºã€‚',
      'state.noSessions': 'æ­¤å·¥ä½œåŒºä¸­æ²¡æœ‰ä¼šè¯ã€‚',
      'state.noMatches': 'æ²¡æœ‰ç¬¦åˆç­›é€‰æ¡ä»¶çš„ä¼šè¯ã€‚',
      'workspace.count': '{count} ä¸ªä¼šè¯',
      'archived.heading': 'å·²å½’æ¡£ï¼ˆ{count}ï¼‰',
      'row.running': 'è¿è¡Œä¸­',
      'row.pinned': 'å·²ç½®é¡¶',
      'row.sub': '{count} ä¸ªå­ä¼šè¯',
      'row.expand': 'å±•å¼€',
      'row.collapse': 'æŠ˜å ',
      'row.delete': 'æ°¸ä¹…åˆ é™¤â€¦',
      'menu.open': 'æ‰“å¼€',
      'menu.delete': 'æ°¸ä¹…åˆ é™¤â€¦',
      'dialog.title': 'æ°¸ä¹…åˆ é™¤ä¼šè¯ï¼Ÿ',
      'dialog.close': 'å…³é—­',
      'dialog.loading': 'æ­£åœ¨æ£€æŸ¥å°†è¢«åˆ é™¤çš„å†…å®¹â€¦',
      'dialog.intro': 'ä½ å³å°†æ°¸ä¹…åˆ é™¤â€œ{title}â€ã€‚',
      'dialog.subOne': 'åŒæ—¶ä¼šåˆ é™¤ 1 ä¸ªå­ä¼šè¯ã€‚',
      'dialog.subMany': 'åŒæ—¶ä¼šåˆ é™¤ {count} ä¸ªå­ä¼šè¯ã€‚',
      'dialog.more': 'â€¦ä»¥åŠå¦å¤– {count} ä¸ª',
      'dialog.irreversible': 'æ­¤æ“ä½œæ— æ³•æ’¤é”€ã€‚è¿™äº›ä¼šè¯åœ¨å·¥ä½œåŒºä¸­åˆ›å»ºçš„æ–‡ä»¶ä¸ä¼šè¢«æ”¹åŠ¨ã€‚',
      'dialog.active': 'å…¶ä¸­ {count} ä¸ªä¼šè¯ä»åœ¨è¿è¡Œï¼Œå°†å…ˆè¢«åœæ­¢ã€‚',
      'dialog.cancel': 'å–æ¶ˆ',
      'dialog.confirm': 'æ°¸ä¹…åˆ é™¤',
      'dialog.confirmStop': 'åœæ­¢å¹¶åˆ é™¤',
      'dialog.deleting': 'æ­£åœ¨åˆ é™¤â€¦',
      'dialog.done': 'å·²åˆ é™¤ {count} ä¸ªä¼šè¯ã€‚',
      'dialog.ok': 'å®Œæˆ',
      'error.plan': 'æ— æ³•è¯»å–ä¼šè¯è¯¦æƒ…ï¼š{message}',
      'error.generic': 'åˆ é™¤å¤±è´¥ï¼š{message}',
      'error.partial': 'å·²åˆ é™¤ {done}ï¼Œä½†æœ‰ {failed} ä¸ªæ— æ³•ç§»é™¤ï¼ˆ{message}ï¼‰ã€‚è¯·é‡è¯•ã€‚',
      'error.stillActive': 'æ— æ³•åœæ­¢æ­£åœ¨è¿è¡Œçš„å·¥ä½œã€‚è¯·åœ¨ä¼šè¯ä¸­åœæ­¢åŽé‡è¯•ã€‚',
      'error.unreachable': 'æ— æ³•è¿žæŽ¥åˆ é™¤æœåŠ¡ã€‚æ’ä»¶æ˜¯å¦å·²åœ¨ä¸»æœºä¸ŠåŠ è½½ï¼Ÿ',
    }

    let t = (key) => key // replaced by ctx.locale.bind in apply()

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ styles â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const CSS = `
.st-root{box-sizing:border-box;height:100%;overflow:auto;padding:20px 24px 40px;color:var(--dsw-alias-label-primary)}
.st-inner{max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
.st-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.st-title{margin:0;font-size:18px;line-height:26px;font-weight:600}
.st-hint{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.st-search{box-sizing:border-box;width:100%;height:34px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:transparent;color:inherit;font:inherit;font-size:13px}
.st-search:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-1px}
.st-note{padding:10px 4px;font-size:13px;color:var(--dsw-alias-label-secondary)}
.st-ws{display:flex;flex-direction:column;gap:2px;margin-top:4px}
.st-wshead{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:none;border-radius:var(--dsw-radius-md);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.st-wshead:hover,.st-wshead:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover)}
.st-wsname{font-size:13px;font-weight:600;white-space:nowrap}
.st-wspath{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.st-count{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.st-chev{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-label-tertiary);transition:transform .12s}
.st-chev[data-open="true"]{transform:rotate(90deg)}
.st-row{box-sizing:border-box;display:flex;align-items:center;gap:6px;min-height:30px;padding:2px 6px 2px 8px;border-radius:var(--dsw-radius-md);cursor:pointer;outline:none}
.st-row:hover,.st-row:focus-visible,.st-row[data-menu="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.st-row:focus-visible{box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.st-rowname{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px}
.st-row[data-archived="true"] .st-rowname{color:var(--dsw-alias-label-tertiary)}
.st-row[data-sub="true"] .st-rowname{color:var(--dsw-alias-label-secondary)}
.st-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-dimmed,#8b949e);opacity:.45}
.st-dot[data-running="true"]{background:var(--dsw-alias-state-success-primary,#3fb950);opacity:1}
.st-badge{flex:none;padding:0 6px;border-radius:999px;font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-module-platform)}
.st-pin{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.st-iconbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:0}
.st-row:hover .st-iconbtn,.st-row:focus-within .st-iconbtn,.st-row[data-menu="true"] .st-iconbtn{opacity:1}
.st-iconbtn:hover,.st-iconbtn:focus-visible{outline:none;color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}
.st-archhead{display:flex;align-items:center;gap:6px;margin:4px 0 0;padding:4px 8px;border:none;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;cursor:pointer;text-align:left}
.st-menu{position:fixed;z-index:2147483000;min-width:200px;padding:4px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);box-shadow:0 8px 28px rgba(0,0,0,.28)}
.st-menuitem{display:flex;width:100%;align-items:center;padding:7px 10px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.st-menuitem:hover,.st-menuitem:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover)}
.st-menuitem[data-danger="true"]{color:var(--dsw-alias-state-error-primary)}
.st-menuitem[data-danger="true"]:hover,.st-menuitem[data-danger="true"]:focus-visible{background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}
/* Entry inside the shipped session menu: same 34px height, 8px padding, 6px gap and 14px icon column as its neighbours. */
.st-shipitem{display:flex;width:100%;align-items:center;gap:6px;min-height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-state-error-primary);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.st-shipitem:hover,.st-shipitem:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}
.st-shipicon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px}
.st-dlg{display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:19px}
.st-dlg p{margin:0}
.st-dlg ul{margin:0;padding-left:18px;color:var(--dsw-alias-label-secondary)}
.st-warn{padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-warn-label)}
.st-err{padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-error-primary)}
.st-foot{display:flex;justify-content:flex-end;gap:8px}
.st-btn{height:32px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.st-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.st-btn:disabled{opacity:.5;cursor:default}
.st-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.st-btn[data-danger="true"]{border-color:transparent;background:var(--dsw-alias-state-error-primary);color:#fff}
.st-btn[data-danger="true"]:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-state-error-primary)}
`

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ tree model (pure) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    /**
     * Workspaces â†’ top-level sessions â†’ sub-sessions, from the two GUI snapshots.
     * With a filter, a session is kept when it matches (then all its sub-sessions stay) or when
     * a descendant matches (then only the matching branch stays).
     */
    function buildTree({ workspaces, sessions, archived = [], pinned = [], filter = '' }) {
      const byId = (sessions && sessions.byId) || {}
      const childrenOf = new Map()
      for (const id of Object.keys(byId)) {
        const parent = byId[id].parentId
        if (parent && byId[parent]) {
          if (!childrenOf.has(parent)) childrenOf.set(parent, [])
          childrenOf.get(parent).push(id)
        }
      }
      const titleOf = (id) => byId[id].displayTitle || id
      for (const list of childrenOf.values()) {
        list.sort((a, b) => (byId[b].updatedAt || 0) - (byId[a].updatedAt || 0) || titleOf(a).localeCompare(titleOf(b)))
      }
      const archivedSet = new Set(archived)
      const pinRank = new Map(pinned.map((id, index) => [id, index]))
      const needle = String(filter || '').trim().toLowerCase()

      const make = (id, trail, ancestorMatched) => {
        const row = byId[id]
        if (!row || trail.has(id)) return null
        const title = titleOf(id)
        const keepAll = ancestorMatched || needle === '' || title.toLowerCase().includes(needle)
        const next = new Set(trail).add(id)
        const children = (childrenOf.get(id) || []).map((child) => make(child, next, keepAll)).filter(Boolean)
        if (!keepAll && children.length === 0) return null
        return {
          id,
          title,
          running: row.running === true,
          archived: archivedSet.has(id),
          pinned: pinRank.has(id),
          children,
          descendants: children.reduce((sum, child) => sum + 1 + child.descendants, 0),
          forceOpen: needle !== '' && children.length > 0,
        }
      }

      const result = []
      for (const workspace of (workspaces && workspaces.items) || []) {
        const top = []
        const archivedNodes = []
        const ids = workspace.sessionIds.filter((id) => byId[id] && !byId[id].parentId && !(byId[id].blank && !byId[id].running))
        ids.sort((a, b) => (pinRank.has(a) ? pinRank.get(a) : Infinity) - (pinRank.has(b) ? pinRank.get(b) : Infinity))
        for (const id of ids) {
          const node = make(id, new Set(), false)
          if (node) (node.archived ? archivedNodes : top).push(node)
        }
        if (needle !== '' && top.length === 0 && archivedNodes.length === 0) continue
        result.push({
          id: workspace.workspaceId,
          title: workspace.title,
          path: workspace.path,
          top,
          archived: archivedNodes,
          total: top.length + archivedNodes.length,
        })
      }
      return result
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ persisted UI state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const ui = (() => {
      let state = { closedWorkspaces: [], openSessions: [], openArchived: [] }
      try {
        const raw = JSON.parse(window.localStorage.getItem(UI_KEY) || 'null')
        if (raw && typeof raw === 'object') state = { ...state, ...raw }
      } catch { /* private mode or corrupt value: start fresh */ }
      const listeners = new Set()
      const save = () => {
        try { window.localStorage.setItem(UI_KEY, JSON.stringify(state)) } catch { /* ignore */ }
      }
      const toggle = (key, id) => {
        const list = new Set(state[key])
        if (list.has(id)) list.delete(id)
        else list.add(id)
        state = { ...state, [key]: [...list] }
        save()
        listeners.forEach((listener) => listener())
      }
      return {
        get: () => state,
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
        toggle,
      }
    })()

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ delete controller â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    let titleLookup = () => null
    /** Whether any of `ids` is shown in the main view, and which workspace owns them (set in apply). */
    let inspectView = () => ({ open: false, workspaceId: null })
    /** Move the main view off a session that no longer exists (set in apply). */
    let leaveView = () => {}

    const controller = (() => {
      let state = { open: false, sessionId: null, title: '', phase: 'idle', plan: null, message: null, doneCount: 0 }
      let seq = 0
      const listeners = new Set()
      const set = (patch) => {
        state = { ...state, ...patch }
        listeners.forEach((listener) => listener())
      }
      const errText = (error) => String((error && error.message) || error)

      async function loadPlan(sessionId, mySeq) {
        try {
          const response = await fetch(`${PLAN_URL}?sessionId=${encodeURIComponent(sessionId)}`, {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          })
          const body = await response.json().catch(() => null)
          if (mySeq !== seq) return
          if (!body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${response.status}`)
          set({ phase: 'ready', plan: body.plan })
        } catch (error) {
          if (mySeq !== seq) return
          set({ phase: 'error', message: t('error.plan', { message: errText(error) }) })
        }
      }

      return {
        getState: () => state,
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
        request(sessionId, title) {
          seq += 1
          set({ open: true, sessionId, title: title || '', phase: 'loading', plan: null, message: null, doneCount: 0 })
          return loadPlan(sessionId, seq)
        },
        cancel() {
          if (state.phase === 'deleting') return
          seq += 1
          set({ open: false })
        },
        async confirm() {
          if (state.phase !== 'ready' || !state.plan) return
          const mySeq = (seq += 1)
          const sessionId = state.sessionId
          const hasActive = state.plan.sessions.some((entry) => entry.active.length > 0)
          // Read this before deleting: afterwards the session rows are gone from the snapshots.
          const view = inspectView(state.plan.sessions.map((entry) => entry.id))
          set({ phase: 'deleting', message: null })
          let response
          let body
          try {
            response = await fetch(DELETE_URL, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-session-tree-intent': 'delete' },
              body: JSON.stringify({ sessionId, stopActivity: hasActive }),
            })
            body = await response.json().catch(() => null)
          } catch {
            if (mySeq === seq) set({ phase: 'ready', message: t('error.unreachable') })
            return
          }
          if (mySeq !== seq) return
          if (body && body.ok === true) {
            // A deleted session left open would still accept messages: step away from it.
            if (view.open) leaveView(view.workspaceId)
            set({ phase: 'done', doneCount: body.removed.length, message: null })
            return
          }
          if (response.status === 404 && body === null) {
            set({ phase: 'ready', message: t('error.unreachable') })
            return
          }
          if (response.status === 409) {
            set({ phase: 'loading', message: null })
            await loadPlan(sessionId, mySeq)
            if (mySeq === seq) set({ message: body && body.error === 'still-active' ? t('error.stillActive') : null })
            return
          }
          if (body && Array.isArray(body.failed) && body.failed.length > 0) {
            set({
              phase: 'ready',
              message: t('error.partial', {
                done: body.removed.length,
                failed: body.failed.length,
                message: body.failed[0].error,
              }),
            })
            await loadPlan(sessionId, mySeq)
            return
          }
          set({ phase: 'ready', message: t('error.generic', { message: (body && body.error) || `HTTP ${response.status}` }) })
        },
        close() {
          seq += 1
          set({ open: false })
        },
      }
    })()

    const useController = () => useSyncExternalStore(controller.subscribe, controller.getState)

    function DeleteDialog() {
      const s = useController()
      if (!s.open) return null
      const plan = s.plan
      const subs = plan ? plan.sessions.slice(1) : []
      const activeCount = plan ? plan.sessions.filter((entry) => entry.active.length > 0).length : 0
      const nameOf = (entry) => titleLookup(entry.id) || entry.title || entry.id.slice(0, 16)
      const busy = s.phase === 'deleting' || s.phase === 'loading'

      let body
      if (s.phase === 'loading') body = h('p', null, t('dialog.loading'))
      else if (s.phase === 'done') body = h('p', null, t('dialog.done', { count: s.doneCount }))
      else if (s.phase === 'error') body = h('div', { className: 'st-err', role: 'alert' }, s.message)
      else {
        body = [
          h('p', { key: 'intro' }, t('dialog.intro', { title: s.title || (plan && nameOf(plan.sessions[0])) || '' })),
          subs.length > 0
            ? h('p', { key: 'sub' }, subs.length === 1 ? t('dialog.subOne') : t('dialog.subMany', { count: subs.length }))
            : null,
          subs.length > 0
            ? h(
              'ul',
              { key: 'list' },
              subs.slice(0, LIST_LIMIT).map((entry) => h('li', { key: entry.id }, nameOf(entry))),
              subs.length > LIST_LIMIT ? h('li', { key: 'more' }, t('dialog.more', { count: subs.length - LIST_LIMIT })) : null,
            )
            : null,
          h('p', { key: 'irr' }, t('dialog.irreversible')),
          activeCount > 0 ? h('div', { key: 'act', className: 'st-warn' }, t('dialog.active', { count: activeCount })) : null,
          s.message ? h('div', { key: 'msg', className: 'st-err', role: 'alert' }, s.message) : null,
          plan && plan.warnings && plan.warnings.length > 0
            ? h('div', { key: 'warn', className: 'st-warn' }, plan.warnings.join(' '))
            : null,
        ]
      }

      const footer = s.phase === 'done'
        ? h('div', { className: 'st-foot' }, h('button', { type: 'button', className: 'st-btn', onClick: controller.close, autoFocus: true }, t('dialog.ok')))
        : h(
          'div',
          { className: 'st-foot' },
          h('button', { type: 'button', className: 'st-btn', onClick: controller.cancel, disabled: s.phase === 'deleting' }, t('dialog.cancel')),
          s.phase === 'error'
            ? null
            : h(
              'button',
              { type: 'button', className: 'st-btn', 'data-danger': 'true', onClick: controller.confirm, disabled: s.phase !== 'ready' },
              s.phase === 'deleting' ? t('dialog.deleting') : activeCount > 0 ? t('dialog.confirmStop') : t('dialog.confirm'),
            ),
        )

      return h(
        P.Modal,
        { open: true, onClose: busy ? () => {} : controller.cancel, title: t('dialog.title'), closeLabel: t('dialog.close'), footer },
        h('div', { className: 'st-dlg' }, body),
      )
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ shipped-menu entry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    function DeleteMenuItem({ sessionId, displayTitle, useMenuOpenState }) {
      const [, setMenuOpen] = useMenuOpenState()
      return h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          className: 'st-shipitem',
          onClick: () => {
            setMenuOpen(false)
            controller.request(sessionId, displayTitle)
          },
        },
        h('span', { className: 'st-shipicon' }, TrashIcon()),
        h('span', null, t('menu.delete')),
      )
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ tree page â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const Chevron = (open) => h(
      'span',
      { className: 'st-chev', 'data-open': open ? 'true' : 'false', 'aria-hidden': 'true' },
      h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M4 2.5 7.5 6 4 9.5' })),
    )

    const TrashIcon = () => h(
      'svg',
      { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
      h('path', { d: 'M2.5 4h11M6 4V2.5h4V4M4 4l.6 9h6.8L12 4M6.8 7v4M9.2 7v4' }),
    )

    const useStore = (store) => {
      const subscribe = useCallback((listener) => store.subscribe(listener), [store])
      return useSyncExternalStore(subscribe, () => store.getSnapshot())
    }

    function ContextMenu({ menu, onClose, onOpen, onDelete }) {
      const ref = useRef(null)
      useEffect(() => {
        const away = (event) => { if (ref.current && !ref.current.contains(event.target)) onClose() }
        const key = (event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }
        document.addEventListener('mousedown', away, true)
        document.addEventListener('keydown', key, true)
        window.addEventListener('blur', onClose)
        window.addEventListener('resize', onClose)
        window.addEventListener('scroll', onClose, true)
        const first = ref.current && ref.current.querySelector('button')
        if (first) first.focus()
        return () => {
          document.removeEventListener('mousedown', away, true)
          document.removeEventListener('keydown', key, true)
          window.removeEventListener('blur', onClose)
          window.removeEventListener('resize', onClose)
          window.removeEventListener('scroll', onClose, true)
        }
      }, [onClose])
      const onKeyDown = (event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const items = [...ref.current.querySelectorAll('button')]
        const at = items.indexOf(document.activeElement)
        items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }
      const left = Math.max(4, Math.min(menu.x, window.innerWidth - 220))
      const top = Math.max(4, Math.min(menu.y, window.innerHeight - 96))
      return ReactDOM.createPortal(
        h(
          'div',
          { ref, className: 'st-menu', role: 'menu', style: { left, top }, onKeyDown },
          h('button', { type: 'button', role: 'menuitem', className: 'st-menuitem', onClick: () => { onClose(); onOpen(menu.node); } }, t('menu.open')),
          h('button', { type: 'button', role: 'menuitem', className: 'st-menuitem', 'data-danger': 'true', onClick: () => { onClose(); onDelete(menu.node); } }, t('menu.delete')),
        ),
        document.body,
      )
    }

    function TreeRow({ node, depth, ctx, menuId, onMenu }) {
      const uiState = useSyncExternalStore(ui.subscribe, ui.get)
      const hasChildren = node.children.length > 0
      const open = hasChildren && (node.forceOpen || uiState.openSessions.includes(node.id))
      const toggle = () => ui.toggle('openSessions', node.id)
      const isSub = depth > 0
      const onKeyDown = (event) => {
        if (event.key === 'Enter') { event.preventDefault(); ctx.open(node) }
        else if (event.key === 'Delete') { event.preventDefault(); ctx.remove(node) }
        else if (event.key === 'ArrowRight' && hasChildren && !open) { event.preventDefault(); toggle() }
        else if (event.key === 'ArrowLeft' && hasChildren && open) { event.preventDefault(); toggle() }
        else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          const box = event.currentTarget.getBoundingClientRect()
          onMenu({ node, x: box.left + 24, y: box.bottom })
        }
      }
      return h(
        'div',
        { role: 'none' },
        h(
          'div',
          {
            className: 'st-row',
            role: 'treeitem',
            tabIndex: 0,
            'aria-level': depth + 2,
            'aria-expanded': hasChildren ? open : undefined,
            'data-archived': node.archived ? 'true' : 'false',
            'data-sub': isSub ? 'true' : 'false',
            'data-menu': menuId === node.id ? 'true' : 'false',
            style: { paddingLeft: 8 + (depth + 1) * 18 },
            onClick: () => ctx.open(node),
            onKeyDown,
            onContextMenu: (event) => { event.preventDefault(); onMenu({ node, x: event.clientX, y: event.clientY }) },
          },
          hasChildren
            ? h(
              'span',
              { onClick: (event) => { event.stopPropagation(); toggle() }, role: 'button', 'aria-label': open ? t('row.collapse') : t('row.expand') },
              Chevron(open),
            )
            : h('span', { className: 'st-chev', 'aria-hidden': 'true' }),
          h('span', { className: 'st-dot', 'data-running': node.running ? 'true' : 'false', title: node.running ? t('row.running') : undefined }),
          h('span', { className: 'st-rowname', title: node.title }, node.title),
          node.pinned ? h('span', { className: 'st-pin', title: t('row.pinned') }, 'â˜…') : null,
          node.descendants > 0
            ? h('span', { className: 'st-badge', title: t('row.sub', { count: node.descendants }) }, node.descendants)
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'st-iconbtn',
              title: t('row.delete'),
              'aria-label': t('row.delete'),
              onClick: (event) => { event.stopPropagation(); ctx.remove(node) },
            },
            TrashIcon(),
          ),
        ),
        open
          ? h('div', { role: 'group' }, node.children.map((child) => h(TreeRow, { key: child.id, node: child, depth: depth + 1, ctx, menuId, onMenu })))
          : null,
      )
    }

    function TreePage({ ctx }) {
      const workspaces = useStore(ctx.workspaces.list)
      const sessions = useStore(ctx.sessions.list)
      const uiState = useSyncExternalStore(ui.subscribe, ui.get)
      const [filter, setFilter] = useState('')
      const [menu, setMenu] = useState(null)
      const closeMenu = useCallback(() => setMenu(null), [])

      const tree = useMemo(
        () => buildTree({ workspaces, sessions, archived: workspaces.archivedSessionIds, pinned: workspaces.pinnedSessionIds, filter }),
        [workspaces, sessions, filter],
      )
      const rowCtx = useMemo(() => ({
        open: (node) => ctx.open(node.id),
        remove: (node) => controller.request(node.id, node.title),
      }), [ctx])

      const loading = workspaces.phase !== 'ready' || sessions.phase !== 'ready'
      const filtering = filter.trim() !== ''
      let content
      if (loading && tree.length === 0) content = h('div', { className: 'st-note', role: 'status' }, t('state.loading'))
      else if (tree.length === 0) content = h('div', { className: 'st-note' }, filtering ? t('state.noMatches') : t('state.noWorkspaces'))
      else {
        content = h('div', { role: 'tree', 'aria-label': t('page.title') }, tree.map((ws) => {
          const wsOpen = filtering || !uiState.closedWorkspaces.includes(ws.id)
          const archivedOpen = filtering || uiState.openArchived.includes(ws.id)
          const row = (node) => h(TreeRow, { key: node.id, node, depth: 0, ctx: rowCtx, menuId: menu && menu.node.id, onMenu: setMenu })
          return h(
            'div',
            { key: ws.id, className: 'st-ws', role: 'none' },
            h(
              'button',
              { type: 'button', className: 'st-wshead', 'aria-expanded': wsOpen, onClick: () => ui.toggle('closedWorkspaces', ws.id) },
              Chevron(wsOpen),
              h('span', { className: 'st-wsname' }, ws.title),
              h('span', { className: 'st-wspath', title: ws.path }, ws.path),
              h('span', { className: 'st-count' }, t('workspace.count', { count: ws.total })),
            ),
            wsOpen
              ? [
                ws.top.length === 0 && ws.archived.length === 0
                  ? h('div', { key: 'none', className: 'st-note' }, t('state.noSessions'))
                  : ws.top.map(row),
                ws.archived.length > 0
                  ? h(
                    'button',
                    { key: 'arch', type: 'button', className: 'st-archhead', 'aria-expanded': archivedOpen, onClick: () => ui.toggle('openArchived', ws.id) },
                    Chevron(archivedOpen),
                    t('archived.heading', { count: ws.archived.length }),
                  )
                  : null,
                archivedOpen ? ws.archived.map(row) : null,
              ]
              : null,
          )
        }))
      }

      return h(
        'div',
        { className: 'st-root' },
        h(
          'div',
          { className: 'st-inner' },
          h('div', { className: 'st-head' }, h('h2', { className: 'st-title' }, t('page.title')), h('span', { className: 'st-hint' }, t('page.hint'))),
          h('input', {
            className: 'st-search',
            type: 'search',
            value: filter,
            placeholder: t('search.placeholder'),
            'aria-label': t('search.placeholder'),
            onChange: (event) => setFilter(event.target.value),
          }),
          content,
        ),
        menu ? h(ContextMenu, { menu, onClose: closeMenu, onOpen: (node) => ctx.open(node.id), onDelete: (node) => controller.request(node.id, node.title) }) : null,
      )
    }

    function PanelIcon({ size }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('rect', { x: 3, y: 3, width: 7, height: 5, rx: 1.2 }),
        h('path', { d: 'M6.5 8v4.5h5M6.5 12.5V18h5' }),
        h('rect', { x: 11.5, y: 10.5, width: 9.5, height: 4, rx: 1.2 }),
        h('rect', { x: 11.5, y: 16, width: 9.5, height: 4, rx: 1.2 }),
      )
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ registration â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    return {
      inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en, de }), 'session-tree: dictionaries')
        t = ctx.locale.bind(NS)
        titleLookup = (id) => {
          const row = ctx.sessions.list.getSnapshot().byId[id]
          return row ? row.displayTitle : null
        }
        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.dataset.plugin = '@local/session-tree'
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => tag.remove()
        }, 'session-tree: styles')

        const open = (id) => {
          try {
            ctx.uiWorkspace.openSession(id)
          } catch { /* a session that is not openable (e.g. an ended sub-agent) is simply ignored */ }
        }
        inspectView = (ids) => {
          const byId = ctx.sessions.list.getSnapshot().byId
          const shown = ids.some((id) => ((byId[id] && byId[id].retainedBy && byId[id].retainedBy.mainView) || 0) > 0)
          const owner = ctx.workspaces.list.getSnapshot().items.find((workspace) => ids.some((id) => workspace.sessionIds.includes(id)))
          return { open: shown, workspaceId: owner ? owner.workspaceId : null }
        }
        leaveView = (workspaceId) => {
          if (workspaceId === null) return
          try {
            Promise.resolve(ctx.uiWorkspace.openWorkspace(workspaceId)).catch(() => { /* the view simply stays */ })
          } catch { /* ditto */ }
        }
        const page = { workspaces: ctx.workspaces, sessions: ctx.sessions, open }

        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, () => h(TreePage, { ctx: page })))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 15, locale: NS, label: () => t('panel') },
          PanelIcon,
        ))
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register(
          { name: 'sidebar.workspaces.session.menu.item', id: 'session-tree.delete', order: 900 },
          DeleteMenuItem,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.delete-dialog', locale: NS },
          DeleteDialog,
        ))
      },
      /** Test hook: the pure tree builder and the string tables. */
      __test: { buildTree, dictionaries: { en, de, zh } },
    }
  },
})
