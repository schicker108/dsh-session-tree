/**
 * Client half of @local/session-tree.
 *
 *  1. A "Session tree" panel in the sidebar: workspaces → sessions → sub-sessions, built live
 *     from the workspace and session lists the GUI already holds (nothing is hard-coded, so
 *     workspaces you add later appear by themselves).
 *  2. "Delete permanently…" in the shipped session menu (right-click and the "…" button) and in
 *     the tree's own right-click menu.
 *  3. One confirmation dialog for both, which asks the host what would be removed first.
 *  4. "Rename…" — the shipped sidebar rename dialog lived inside the region the tree replaces,
 *     so the tree brings it back with its own dialog over the same host call.
 *  5. "Add sub-session…" — forks the session (the child starts with the parent's full context)
 *     and nests it under the parent; the link is the plugin's own record (links-core.js).
 *
 * Permanent deletion is done by the host half (index.js / api.js); this file only asks.
 */
window.__ModuleLoader__.load({
  id: '@local/session-tree',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = React

    const NS = 'sessionTree'
    const PANEL_ID = 'session-tree'
    const PLAN_URL = '/session-tree/plan'
    const DELETE_URL = '/session-tree/delete'
    const LINKS_URL = '/session-tree/links'
    const LINK_URL = '/session-tree/link'
    const KNOWLEDGE_URL = '/session-tree/knowledge'
    const DONE_KEY = 'session-tree.done.v1'
    const UI_KEY = 'session-tree.ui.v1'
    const LIST_LIMIT = 8

    // ───────────────────────────── dictionaries ─────────────────────────────
    const en = {
      panel: 'Session tree',
      'page.title': 'Workspaces and sessions',
      'page.hint': 'Right-click a session to rename it, add a sub-session or delete it.',
      'search.placeholder': 'Filter sessions…',
      'state.loading': 'Loading sessions…',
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
      'row.delete': 'Delete permanently…',
      'menu.open': 'Open',
      'menu.rename': 'Rename…',
      'menu.subsession': 'Add sub-session…',
      'menu.moveUnder': 'Move under…',
      'menu.detach': 'Remove from sub-sessions',
      'move.title': 'Move session',
      'move.prompt': 'Move “{title}” under which session?',
      'move.none': 'No other session could take it as a sub-session.',
      'move.confirm': 'Move',
      'move.pending': 'Moving…',
      'time.branch': 'Newest activity in this branch',
      'row.done': 'Answer finished — not opened yet',
      'row.waiting': 'Waiting for you',
      'row.waitApproval': 'Waiting for your approval',
      'row.waitQuestion': 'The agent is asking you something',
      'row.waitPlan': 'Waiting for your okay on the plan',
      'menu.fork': 'Fork session',
      'error.forkRequiresOpen': 'Open the original session to complete migration before creating a branch.',
      'menu.subsessionSummary': 'Add sub-session with a summary…',
      'error.briefing': 'The sub-session was created, but its briefing could not be sent: {message}',
      'menu.delete': 'Delete permanently…',
      'rename.title': 'Rename session',
      'rename.field': 'Session name',
      'rename.confirm': 'Rename',
      'rename.pending': 'Renaming…',
      'dialog.title': 'Delete session permanently?',
      'dialog.close': 'Close',
      'dialog.loading': 'Checking what would be deleted…',
      'dialog.intro': 'You are about to permanently delete “{title}”.',
      'dialog.subOne': 'This also deletes 1 sub-session.',
      'dialog.subMany': 'This also deletes {count} sub-sessions.',
      'dialog.more': '…and {count} more',
      'dialog.irreversible': 'This cannot be undone. Files these sessions created in the workspace are not touched.',
      'dialog.active': 'Work is still running in {count} of these sessions. It will be stopped first.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete permanently',
      'dialog.confirmStop': 'Stop and delete',
      'dialog.deleting': 'Deleting…',
      'dialog.done': 'Deleted {count} session(s).',
      'dialog.doneHidden': 'DSH keeps {count} of them in memory until it restarts. Their files are gone and they are hidden from your lists.',
      'dialog.ok': 'Done',
      'state.openClassic': 'Add one in the Classic list',
      'side.title': 'Workspaces',
      'pinned.heading': 'Pinned sessions',
      'now.heading': 'Happening now',
      'side.filter': 'Filter sessions',
      'side.classic': 'Classic list (the shipped look)',
      'side.addWorkspace': 'Add workspace…',
      'menu.ws.rename': 'Rename workspace…',
      'menu.ws.remove': 'Remove workspace from DSH…',
      'menu.showTree': 'Show session tree in the sidebar',
      'ws.rename.title': 'Rename workspace',
      'ws.add.title': 'Add workspace',
      'ws.delete.title': 'Remove workspace?',
      'ws.delete.prompt': 'Remove "{title}" from DSH?',
      'ws.delete.note': 'Nothing is deleted on disk — the sessions stay, and the folder can be added again any time.',
      'ws.field.name': 'Name',
      'ws.field.path': 'Folder path',
      'ws.add.placeholder': 'Path to an existing folder, e.g. D:\\projects\\my-game',
      'ws.action.rename': 'Rename',
      'ws.action.add': 'Add',
      'ws.action.remove': 'Remove',
      'side.newHere': 'New session in this workspace',
      'side.failed': 'The tree could not be shown ({message}).',
      'menu.pin': 'Pin session',
      'menu.unpin': 'Unpin session',
      'menu.archive': 'Archive session',
      'menu.unarchive': 'Unarchive session',
      'menu.copyId': 'Copy session ID',
      'menu.newSession': 'New session here',
      'menu.copyPath': 'Copy folder path',
      'archive.stopTitle': 'Stop running work and archive?',
      'archive.stopText': 'Work is still running in “{title}”. Archiving stops it first.',
      'archive.confirm': 'Stop and archive',
      'error.action': 'That did not work: {message}',
      'page.useSidebar': 'Show this tree in the sidebar',
      'error.plan': 'Could not read the session details: {message}',
      'error.generic': 'Could not delete: {message}',
      'error.partial': 'Deleted {done}, but {failed} could not be removed ({message}). Try again.',
      'error.stillActive': 'Running work could not be stopped. Stop it in the session and try again.',
      'error.unreachable': 'The delete service is not reachable. Is the plugin loaded on the host?',
      'error.link': 'The sub-session was created, but the tree could not record it: {message}',
    }
    const de = {
      panel: 'Sitzungsbaum',
      'page.title': 'Workspaces und Sitzungen',
      'page.hint': 'Rechtsklick auf eine Sitzung: umbenennen, Untersitzung hinzufügen oder endgültig löschen.',
      'search.placeholder': 'Sitzungen filtern…',
      'state.loading': 'Sitzungen werden geladen…',
      'state.noWorkspaces': 'Noch keine Workspaces.',
      'state.noSessions': 'Keine Sitzungen in diesem Workspace.',
      'state.noMatches': 'Keine Sitzung passt zum Filter.',
      'workspace.count': '{count} Sitzungen',
      'archived.heading': 'Archiviert ({count})',
      'row.running': 'Läuft',
      'row.pinned': 'Angeheftet',
      'row.sub': '{count} Untersitzungen',
      'row.expand': 'Aufklappen',
      'row.collapse': 'Zuklappen',
      'row.delete': 'Endgültig löschen…',
      'menu.open': 'Öffnen',
      'menu.rename': 'Umbenennen…',
      'menu.subsession': 'Untersitzung hinzufügen…',
      'menu.moveUnder': 'Unter andere Sitzung verschieben…',
      'menu.detach': 'Aus Untersitzungen entfernen',
      'move.title': 'Sitzung verschieben',
      'move.prompt': 'Unter welche Sitzung soll „{title}“ verschoben werden?',
      'move.none': 'Es gibt keine Sitzung, unter die diese passen würde.',
      'move.confirm': 'Verschieben',
      'move.pending': 'Verschieben…',
      'time.branch': 'Neueste Aktivität in diesem Zweig',
      'row.done': 'Antwort fertig — noch nicht geöffnet',
      'row.waiting': 'Wartet auf dich',
      'row.waitApproval': 'Wartet auf deine Freigabe',
      'row.waitQuestion': 'Der Agent stellt dir eine Frage',
      'row.waitPlan': 'Wartet auf deine Freigabe des Plans',
      'menu.fork': 'Sitzung abzweigen',
      'error.forkRequiresOpen': 'Öffnen Sie die ursprüngliche Sitzung, um die Migration abzuschließen, bevor Sie einen Zweig erstellen.',
      'menu.subsessionSummary': 'Untersitzung mit Zusammenfassung hinzufügen…',
      'error.briefing': 'Die Untersitzung wurde erstellt, aber ihre Zusammenfassung konnte nicht gesendet werden: {message}',
      'menu.delete': 'Endgültig löschen…',
      'rename.title': 'Sitzung umbenennen',
      'rename.field': 'Sitzungsname',
      'rename.confirm': 'Umbenennen',
      'rename.pending': 'Wird umbenannt…',
      'dialog.title': 'Sitzung endgültig löschen?',
      'dialog.close': 'Schließen',
      'dialog.loading': 'Es wird geprüft, was gelöscht würde…',
      'dialog.intro': 'Du bist dabei, „{title}“ endgültig zu löschen.',
      'dialog.subOne': 'Damit wird auch 1 Untersitzung gelöscht.',
      'dialog.subMany': 'Damit werden auch {count} Untersitzungen gelöscht.',
      'dialog.more': '…und {count} weitere',
      'dialog.irreversible': 'Das lässt sich nicht rückgängig machen. Dateien, die diese Sitzungen im Workspace erstellt haben, bleiben unberührt.',
      'dialog.active': 'In {count} dieser Sitzungen läuft noch Arbeit. Sie wird zuerst gestoppt.',
      'dialog.cancel': 'Abbrechen',
      'dialog.confirm': 'Endgültig löschen',
      'dialog.confirmStop': 'Stoppen und löschen',
      'dialog.deleting': 'Wird gelöscht…',
      'dialog.done': '{count} Sitzung(en) gelöscht.',
      'dialog.doneHidden': 'DSH hält {count} davon bis zum Neustart noch im Speicher. Die Dateien sind weg, in deinen Listen sind sie ausgeblendet.',
      'dialog.ok': 'Fertig',
      'state.openClassic': 'In der klassischen Liste hinzufügen',
      'side.title': 'Workspaces',
      'pinned.heading': 'Angeheftete Sitzungen',
      'now.heading': 'Jetzt aktiv',
      'side.filter': 'Sitzungen filtern',
      'side.classic': 'Klassische Liste (die Original-Ansicht)',
      'side.addWorkspace': 'Workspace hinzufügen…',
      'menu.ws.rename': 'Workspace umbenennen…',
      'menu.ws.remove': 'Workspace aus DSH entfernen…',
      'menu.showTree': 'Sitzungsbaum in der Seitenleiste zeigen',
      'ws.rename.title': 'Workspace umbenennen',
      'ws.add.title': 'Workspace hinzufügen',
      'ws.delete.title': 'Workspace entfernen?',
      'ws.delete.prompt': '„{title}“ aus DSH entfernen?',
      'ws.delete.note': 'Auf der Festplatte wird nichts gelöscht — die Sitzungen bleiben, der Ordner lässt sich jederzeit wieder hinzufügen.',
      'ws.field.name': 'Name',
      'ws.field.path': 'Ordnerpfad',
      'ws.add.placeholder': 'Pfad zu einem vorhandenen Ordner, z. B. D:\\Projekte\\mein-spiel',
      'ws.action.rename': 'Umbenennen',
      'ws.action.add': 'Hinzufügen',
      'ws.action.remove': 'Entfernen',
      'side.newHere': 'Neue Sitzung in diesem Workspace',
      'side.failed': 'Der Baum konnte nicht angezeigt werden ({message}).',
      'menu.pin': 'Sitzung anheften',
      'menu.unpin': 'Anheften aufheben',
      'menu.archive': 'Sitzung archivieren',
      'menu.unarchive': 'Archivierung aufheben',
      'menu.copyId': 'Sitzungs-ID kopieren',
      'menu.newSession': 'Neue Sitzung hier',
      'menu.copyPath': 'Ordnerpfad kopieren',
      'archive.stopTitle': 'Laufende Arbeit stoppen und archivieren?',
      'archive.stopText': 'In „{title}“ läuft noch Arbeit. Beim Archivieren wird sie zuerst gestoppt.',
      'archive.confirm': 'Stoppen und archivieren',
      'error.action': 'Das hat nicht geklappt: {message}',
      'page.useSidebar': 'Diesen Baum in der Seitenleiste zeigen',
      'error.plan': 'Die Sitzungsdetails konnten nicht gelesen werden: {message}',
      'error.generic': 'Löschen fehlgeschlagen: {message}',
      'error.partial': '{done} gelöscht, aber {failed} konnten nicht entfernt werden ({message}). Bitte erneut versuchen.',
      'error.stillActive': 'Laufende Arbeit konnte nicht gestoppt werden. Stoppe sie in der Sitzung und versuche es erneut.',
      'error.unreachable': 'Der Löschdienst ist nicht erreichbar. Ist das Plugin auf dem Host geladen?',
      'error.link': 'Die Untersitzung wurde erstellt, aber der Baum konnte sie nicht speichern: {message}',
    }
    const zh = {
      panel: '会话树',
      'page.title': '工作区与会话',
      'page.hint': '右键点击会话即可重命名、添加子会话或永久删除。',
      'search.placeholder': '筛选会话…',
      'state.loading': '正在加载会话…',
      'state.noWorkspaces': '还没有工作区。',
      'state.noSessions': '此工作区中没有会话。',
      'state.noMatches': '没有符合筛选条件的会话。',
      'workspace.count': '{count} 个会话',
      'archived.heading': '已归档（{count}）',
      'row.running': '运行中',
      'row.pinned': '已置顶',
      'row.sub': '{count} 个子会话',
      'row.expand': '展开',
      'row.collapse': '折叠',
      'row.delete': '永久删除…',
      'menu.open': '打开',
      'menu.rename': '重命名…',
      'menu.subsession': '添加子会话…',
      'menu.moveUnder': '移动到其他会话下…',
      'menu.detach': '从子会话中移除',
      'move.title': '移动会话',
      'move.prompt': '要把“{title}”移动到哪个会话下？',
      'move.none': '没有其他会话可以容纳它。',
      'move.confirm': '移动',
      'move.pending': '移动中…',
      'time.branch': '此分支中最近的活动',
      'row.done': '回答已完成 — 尚未打开',
      'row.waiting': '等待你的处理',
      'row.waitApproval': '等待你的批准',
      'row.waitQuestion': '智能体在等你回答',
      'row.waitPlan': '等待你确认计划',
      'menu.fork': '分叉会话',
      'error.forkRequiresOpen': '请先打开原会话完成迁移，再创建分支。',
      'menu.subsessionSummary': '添加带摘要的子会话…',
      'error.briefing': '子会话已创建，但其摘要未能发送：{message}',
      'menu.delete': '永久删除…',
      'rename.title': '重命名会话',
      'rename.field': '会话名称',
      'rename.confirm': '重命名',
      'rename.pending': '正在重命名…',
      'dialog.title': '永久删除会话？',
      'dialog.close': '关闭',
      'dialog.loading': '正在检查将被删除的内容…',
      'dialog.intro': '你即将永久删除“{title}”。',
      'dialog.subOne': '同时会删除 1 个子会话。',
      'dialog.subMany': '同时会删除 {count} 个子会话。',
      'dialog.more': '…以及另外 {count} 个',
      'dialog.irreversible': '此操作无法撤销。这些会话在工作区中创建的文件不会被改动。',
      'dialog.active': '其中 {count} 个会话仍在运行，将先被停止。',
      'dialog.cancel': '取消',
      'dialog.confirm': '永久删除',
      'dialog.confirmStop': '停止并删除',
      'dialog.deleting': '正在删除…',
      'dialog.done': '已删除 {count} 个会话。',
      'dialog.doneHidden': 'DSH 在重启前仍会在内存中保留其中 {count} 个。它们的文件已删除，并已从列表中隐藏。',
      'dialog.ok': '完成',
      'state.openClassic': '在经典列表中添加',
      'side.title': '工作区',
      'pinned.heading': '已置顶会话',
      'now.heading': '当前进行中',
      'side.filter': '筛选会话',
      'side.classic': '经典列表（原版外观）',
      'side.addWorkspace': '添加工作区…',
      'menu.ws.rename': '重命名工作区…',
      'menu.ws.remove': '从 DSH 移除工作区…',
      'menu.showTree': '在侧边栏显示会话树',
      'ws.rename.title': '重命名工作区',
      'ws.add.title': '添加工作区',
      'ws.delete.title': '移除工作区？',
      'ws.delete.prompt': '从 DSH 移除“{title}”？',
      'ws.delete.note': '磁盘上不会删除任何内容 — 会话全部保留，文件夹随时可以重新添加。',
      'ws.field.name': '名称',
      'ws.field.path': '文件夹路径',
      'ws.add.placeholder': '现有文件夹的路径，例如 D:\\projects\\my-game',
      'ws.action.rename': '重命名',
      'ws.action.add': '添加',
      'ws.action.remove': '移除',
      'side.newHere': '在此工作区新建会话',
      'side.failed': '无法显示会话树（{message}）。',
      'menu.pin': '置顶会话',
      'menu.unpin': '取消置顶',
      'menu.archive': '归档会话',
      'menu.unarchive': '取消归档',
      'menu.copyId': '复制会话 ID',
      'menu.newSession': '在此新建会话',
      'menu.copyPath': '复制文件夹路径',
      'archive.stopTitle': '停止运行并归档？',
      'archive.stopText': '“{title}”仍在运行。归档会先停止它。',
      'archive.confirm': '停止并归档',
      'error.action': '操作失败：{message}',
      'page.useSidebar': '在侧边栏中显示此树',
      'error.plan': '无法读取会话详情：{message}',
      'error.generic': '删除失败：{message}',
      'error.partial': '已删除 {done}，但有 {failed} 个无法移除（{message}）。请重试。',
      'error.stillActive': '无法停止正在运行的工作。请在会话中停止后重试。',
      'error.unreachable': '无法连接删除服务。插件是否已在主机上加载？',
      'error.link': '子会话已创建，但会话树未能记录它：{message}',
    }

    let t = (key) => key // replaced by ctx.locale.bind in apply()

    // ───────────────────────────── styles ─────────────────────────────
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
.st-dot-done{background:var(--dsw-alias-state-success-primary,#3fb950);opacity:1}
.st-wait{flex:none;box-sizing:border-box;display:inline-flex;align-items:center;margin-left:2px;color:#221a05;background:var(--dsw-alias-state-warning-primary,#f0b23f);border-radius:4px;font-size:15px;font-weight:800;line-height:20px;padding:0 5px;animation:st-stab 2s ease-in-out infinite}
.st-wait-arrow{width:0;height:0;border-top:10px solid transparent;border-bottom:10px solid transparent;border-right:8px solid var(--dsw-alias-state-warning-primary,#f0b23f)}
/* every cycle the marker pops out of the chat-window side, scales up and stabs at the name */
@keyframes st-stab{0%,6%{transform:translateX(56px) scale(.5);opacity:0}30%{transform:translateX(0) scale(1);opacity:1}78%{transform:translateX(0) scale(1);opacity:1}100%{transform:translateX(56px) scale(.5);opacity:0}}
.st-spin{flex:none;box-sizing:border-box;width:11px;height:11px;margin:0 -2px;border:1.6px solid var(--dsw-alias-border-l1,rgba(128,128,128,.35));border-top-color:var(--dsw-alias-state-business-primary,#4c8dff);border-radius:50%;animation:st-spin .9s linear infinite}
@keyframes st-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.st-spin{animation:none;border-top-color:var(--dsw-alias-state-success-primary,#3fb950)}.st-wait{animation:none}}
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
/* Self-contained modal (the host's primitives are not used). */
.st-modal-backdrop{position:fixed;inset:0;z-index:2147482999;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.42)}
.st-modal{box-sizing:border-box;display:flex;flex-direction:column;gap:14px;width:min(440px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:18px 20px;border:.5px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);box-shadow:0 12px 40px rgba(0,0,0,.35);outline:none}
.st-modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.st-modal-title{margin:0;font-size:15px;line-height:22px;font-weight:600}
.st-modal-body{min-width:0}
.st-modal-foot{display:flex;justify-content:flex-end}
/* The sidebar variant: the tree in place of the shipped Workspaces list. */
.st-side{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;overflow-y:auto;padding:0 4px 8px;color:var(--dsw-alias-label-primary)}
.st-sidehead{display:flex;align-items:center;gap:2px;padding:6px 6px 4px 8px;color:var(--dsw-alias-label-secondary);font-size:13px}
.st-sidetitle{flex:1 1 auto;min-width:0}
.st-hbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.st-hbtn:hover,.st-hbtn:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.st-side .st-search{height:30px;margin:0 4px 6px;width:calc(100% - 8px)}
.st-side .st-ws{margin-top:2px}
.st-side .st-wshead{padding:5px 6px;gap:6px}
.st-side .st-wsname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 auto;font-weight:500}
.st-wsplus{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary);opacity:0}
.st-wshead:hover .st-wsplus,.st-wshead:focus-visible .st-wsplus{opacity:1}
.st-wsplus:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.st-side .st-row{min-height:28px;gap:5px;padding-top:1px;padding-bottom:1px}
.st-side .st-rowname{font-size:13px}
.st-fly{position:fixed;width:312px;z-index:16000;display:flex;flex-direction:column;gap:2px;overflow:hidden;padding:6px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);box-shadow:0 10px 30px rgba(0,0,0,.28)}
.st-flyhead{display:flex;align-items:center;gap:8px;padding:4px 6px 2px;color:var(--dsw-alias-label-secondary);font-size:13px}
.st-flybody{overflow-y:auto;max-height:420px;min-width:0}
.st-row[data-selected="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.st-time{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.st-wstag{flex:0 1 auto;max-width:84px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;line-height:15px;color:var(--dsw-alias-label-tertiary)}
.st-star{flex:none;border:none;background:transparent;padding:0 2px;font:inherit;font-size:12px;line-height:16px;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:0}
.st-row:hover .st-star,.st-row:focus-within .st-star{opacity:1}
.st-star[data-pinned="true"]{opacity:1;color:#e8b339}
.st-morebtn{margin:2px 0 2px 24px;padding:3px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;text-align:left;cursor:pointer}
.st-morebtn:hover,.st-morebtn:focus-visible{outline:none;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.st-notice{margin:2px 4px 6px;padding:5px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:17px}
.st-rail{display:flex;justify-content:center;padding:6px 0}
/* Entry inside the shipped session menu: same 34px height, 8px padding, 6px gap and 14px icon column as its neighbours. */
.st-shipitem{display:flex;width:100%;align-items:center;gap:6px;min-height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-state-error-primary);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.st-shipitem:hover,.st-shipitem:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}
.st-shipicon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px}
.st-shipitem-plain{display:flex;width:100%;align-items:center;gap:6px;min-height:34px;padding:0 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:inherit;font:inherit;font-size:13px;text-align:left;cursor:pointer}
.st-shipitem-plain:hover,.st-shipitem-plain:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover)}
.st-toast{position:fixed;right:16px;bottom:16px;z-index:2147483000;max-width:420px;padding:7px 11px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-size:12px;line-height:17px;box-shadow:0 8px 28px rgba(0,0,0,.28)}
.st-dlg{display:flex;flex-direction:column;gap:10px;font-size:13px;line-height:19px}
.st-dlg p{margin:0}
.st-note-line{color:var(--dsw-alias-label-secondary)}
.st-dlg ul{margin:0;padding-left:18px;color:var(--dsw-alias-label-secondary)}
.st-warn{padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-warn-label)}
.st-err{padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-error-primary)}
.st-pick{display:flex;flex-direction:column;gap:2px;max-height:300px;overflow-y:auto;margin:4px 0}
.st-pickitem{display:flex;align-items:center;min-height:30px;padding:0 8px;border:1px solid transparent;border-radius:var(--dsw-radius-sm);background:transparent;color:inherit;font:inherit;font-size:13px;text-align:left;cursor:pointer}
.st-pickitem:hover:not(:disabled),.st-pickitem:focus-visible{outline:none;background:var(--dsw-alias-interactive-bg-hover)}
.st-pickitem[data-selected="true"]{border-color:var(--dsw-alias-border-brand,var(--dsw-alias-border-strong));background:var(--dsw-alias-bg-module-platform)}
.st-foot{display:flex;justify-content:flex-end;gap:8px}
.st-btn{height:32px;padding:0 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.st-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.st-btn:disabled{opacity:.5;cursor:default}
.st-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.st-btn[data-danger="true"]{border-color:transparent;background:var(--dsw-alias-state-error-primary);color:#fff}
.st-btn[data-danger="true"]:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-state-error-primary)}
.st-rename{box-sizing:border-box;width:100%;height:34px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.st-rename:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
`

    // ───────────────────────────── tree model (pure) ─────────────────────────────
    /**
     * Workspaces → top-level sessions → sub-sessions, from the two GUI snapshots.
     * `links` ({ childId: parentId }) is the plugin's own sub-session record: a linked session
     * is an ordinary session, so it nests under its link parent instead of standing at top level.
     * With a filter, a session is kept when it matches (then all its sub-sessions stay) or when
     * a descendant matches (then only the matching branch stays).
     */
    function buildTree({ workspaces, sessions, archived = [], pinned = [], filter = '', links = {}, done = [], waiting = {}, priority = false }) {
      const doneSet = new Set(done)
      const byId = (sessions && sessions.byId) || {}
      const childrenOf = new Map()
      for (const id of Object.keys(byId)) {
        const parent = byId[id].parentId
        if (parent && byId[parent]) {
          if (!childrenOf.has(parent)) childrenOf.set(parent, [])
          childrenOf.get(parent).push(id)
        }
      }
      // Plugin links: only ordinary sessions (no host parent) under a session that exists.
      // A link that would close a cycle is dropped — the tree must stay walkable.
      const linkParentOf = new Map()
      for (const [childId, parentId] of Object.entries(links)) {
        if (childId === parentId) continue
        const child = byId[childId]
        if (!child || child.parentId || !byId[parentId] || linkParentOf.has(childId)) continue
        let at = parentId
        let cyclic = false
        const seen = new Set([childId])
        while (at !== undefined) {
          if (seen.has(at)) { cyclic = true; break }
          seen.add(at)
          at = linkParentOf.get(at)
        }
        if (cyclic) continue
        linkParentOf.set(childId, parentId)
      }
      for (const [childId, parentId] of linkParentOf) {
        if (!childrenOf.has(parentId)) childrenOf.set(parentId, [])
        childrenOf.get(parentId).push(childId)
      }
      const titleOf = (id) => byId[id].displayTitle || id
      // Sibling order is NOT decided here: it uses each branch's freshest member, which only
      // the assembled nodes know — see the sort inside make().
      const archivedSet = new Set(archived)
      const pinRank = new Map(pinned.map((id, index) => [id, index]))
      const needle = String(filter || '').trim().toLowerCase()
      /** Any finished answer inside this branch (node itself or deeper). */
      const hasDone = (node) => node.done === true || node.children.some(hasDone)
      const countDone = (node) => (node.done ? 1 : 0) + node.children.reduce((sum, child) => sum + countDone(child), 0)
      /** A request waiting on a human inside this branch (approval, question, plan review). */
      const hasWaiting = (node) => node.waiting !== '' || node.children.some(hasWaiting)
      const countWaiting = (node) => (node.waiting !== '' ? 1 : 0) + node.children.reduce((sum, child) => sum + countWaiting(child), 0)

      const make = (id, trail, ancestorMatched) => {
        const row = byId[id]
        if (!row || trail.has(id)) return null
        const title = titleOf(id)
        const keepAll = ancestorMatched || needle === '' || title.toLowerCase().includes(needle)
        const next = new Set(trail).add(id)
        const children = (childrenOf.get(id) || []).map((child) => make(child, next, keepAll)).filter(Boolean)
        if (!keepAll && children.length === 0) return null
        // The branch's timestamp: its own activity or the freshest activity of anything inside it.
        // Sorting (and the time label) uses this, so a session stays where its work is — moving a
        // busy session under an idle parent lifts the whole branch, and vice versa.
        children.sort((a, b) => b.activeAt - a.activeAt || a.title.localeCompare(b.title))
        const updatedAt = Number(row.updatedAt) || 0
        let activeAt = updatedAt
        for (const child of children) if (child.activeAt > activeAt) activeAt = child.activeAt
        return {
          id,
          title,
          // A real workspace session (may be renamed / pinned / archived / deleted on its own),
          // as opposed to a sub-agent child, which only ever exists inside its parent's subtree.
          top: !row.parentId,
          running: row.running === true,
          // Working itself, or somewhere below it: lets a collapsed parent still show the spinner.
          anyRunning: row.running === true || children.some((child) => child.anyRunning),
          updatedAt,
          activeAt,
          // An answer finished since the session was last opened (edge-detected running → idle).
          done: doneSet.has(id),
          // A request waiting on a human right now: 'approval', 'question', 'plan-review', …
          // ('' when nothing here waits — anyWaiting carries a request from deeper inside).
          waiting: waiting[id] === undefined ? '' : waiting[id],
          anyWaiting: waiting[id] !== undefined || children.some((child) => child.anyWaiting),
          selected: Boolean(row.retainedBy && row.retainedBy.mainView > 0),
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
        // Linked children render under their link parent, not beside it.
        const ids = workspace.sessionIds.filter((id) => byId[id] && !byId[id].parentId && !linkParentOf.has(id) && !(byId[id].blank && !byId[id].running))
        for (const id of ids) {
          const node = make(id, new Set(), false)
          if (node) (node.archived ? archivedNodes : top).push(node)
        }
        // Pinned keep their places at the head. Then, in a hover flyout (priority), working
        // branches first and freshly-finished ones next, so the flyout opens on whatever needs
        // attention; everywhere else, and for the rest of the flyout, branches sort by their
        // BRANCH timestamp — the node's own activity or the freshest activity of any session
        // inside it. A message lands, the store pushes, and the branch moves as one.
        const rankOf = (node) => (hasWaiting(node) ? 0 : node.anyRunning ? 1 : hasDone(node) ? 2 : 3)
        top.sort((a, b) =>
          (pinRank.has(a.id) ? pinRank.get(a.id) : Infinity) - (pinRank.has(b.id) ? pinRank.get(b.id) : Infinity)
          || (priority ? rankOf(a) - rankOf(b) : 0)
          || b.activeAt - a.activeAt
          || a.title.localeCompare(b.title))
        archivedNodes.sort((a, b) => b.activeAt - a.activeAt || a.title.localeCompare(b.title))
        if (needle !== '' && top.length === 0 && archivedNodes.length === 0) continue
        result.push({
          id: workspace.workspaceId,
          title: workspace.title,
          path: workspace.path,
          top,
          archived: archivedNodes,
          total: top.length + archivedNodes.length,
          // Status for the workspace row itself: anything working inside, and answers that
          // finished while nobody was looking.
          running: top.concat(archivedNodes).some((node) => node.anyRunning),
          doneCount: top.concat(archivedNodes).reduce((sum, node) => sum + countDone(node), 0),
          waitingCount: top.concat(archivedNodes).reduce((sum, node) => sum + countWaiting(node), 0),
        })
      }
      return result
    }

    /**
     * The starred ones, flattened like the happening-now rows and tagged with their workspace —
     * the host's own pinned list, newest activity first. Archived rows keep their star where it
     * was set (inside the archive group) and do not join the list.
     */
    function buildPinned(tree) {
      const hits = []
      const seen = new Set()
      const walk = (nodes, wsTitle) => {
        for (const node of nodes) {
          if (node.pinned && !node.archived && !seen.has(node.id)) {
            seen.add(node.id)
            hits.push({ ...node, children: [], descendants: 0, wsTitle })
          }
          walk(node.children, wsTitle)
        }
      }
      for (const ws of tree) { walk(ws.top, ws.title); walk(ws.archived, ws.title) }
      hits.sort((a, b) => b.activeAt - a.activeAt)
      return hits
    }

    /**
     * Sessions that ask to be seen right now, flattened from the whole tree and tagged with
     * their workspace: waiting on a human, working, finished while nobody watched, or the one
     * open in the main view. Attention first (waiting, then working, then finished, then the
     * open one), newest within each group.
     */
    function buildActive(tree) {
      const hits = []
      const seen = new Set()
      const walk = (nodes, wsTitle) => {
        for (const node of nodes) {
          if (!seen.has(node.id) && (node.anyWaiting || node.running || node.done || node.selected)) {
            seen.add(node.id)
            hits.push({ ...node, children: [], descendants: 0, wsTitle })
          }
          walk(node.children, wsTitle)
        }
      }
      for (const ws of tree) { walk(ws.top, ws.title); walk(ws.archived, ws.title) }
      const rank = (node) => (node.anyWaiting ? 0 : node.running ? 1 : node.done ? 2 : 3)
      hits.sort((a, b) => rank(a) - rank(b) || b.activeAt - a.activeAt)
      return hits
    }

    /** Reads like the other stores, for the (rare) client without the uiSession service. */
    const EMPTY_STATUS = { getSnapshot: () => new Map(), subscribe: () => () => {} }
    /** { [sessionId]: kind } for every session whose UI is waiting on the user right now. */
    const waitingOf = (statuses) => {
      const out = {}
      for (const [id, status] of statuses) if (status && status.pendingInteraction) out[id] = status.pendingInteraction.kind || 'attention'
      return out
    }
    /** Why a row glows amber: the open request's kind, or the plain "waits for you" from below. */
    const waitLabel = (node) => node.waiting === 'approval' ? t('row.waitApproval')
      : node.waiting === 'question' ? t('row.waitQuestion')
      : node.waiting === 'plan-review' ? t('row.waitPlan')
      : t('row.waiting')
    // The attention marker, sitting RIGHT of the name: a big blinking amber "!" with a left-pointing
    // arrowhead at the session; the st-stab animation slides it in from the right on every cycle.
    const waitBadge = (label) => h('span', { className: 'st-wait', role: 'img', 'aria-label': label, title: label },
      h('i', { className: 'st-wait-arrow', 'aria-hidden': 'true' }),
      '!',
    )

    /**
     * Candidate new parents for moving `sessionId`: ordinary live sessions, excluding the session
     * itself, its linked descendants (moving under one would close a cycle), archived and blank rows.
     * Alphabetical — this feeds a picker list, not the sidebar's pinned/updated ordering.
     */
    function moveCandidates(sessionId, sessions, links = {}, archived = []) {
      const byId = (sessions && sessions.byId) || {}
      const childIdsOf = new Map()
      for (const [childId, parentId] of Object.entries(links)) {
        if (!childIdsOf.has(parentId)) childIdsOf.set(parentId, [])
        childIdsOf.get(parentId).push(childId)
      }
      const banned = new Set([sessionId])
      const queue = [sessionId]
      while (queue.length > 0) {
        for (const child of childIdsOf.get(queue.shift()) || []) {
          if (banned.has(child)) continue
          banned.add(child)
          queue.push(child)
        }
      }
      const gone = new Set(archived)
      const out = []
      for (const id of Object.keys(byId)) {
        const row = byId[id]
        if (banned.has(id) || row.parentId || row.blank || gone.has(id)) continue
        out.push({ id, title: row.displayTitle || id })
      }
      out.sort((a, b) => a.title.localeCompare(b.title))
      return out
    }

    // ───────────────────────────── persisted UI state ─────────────────────────────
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

    // ───────────────────────────── sidebar mode ─────────────────────────────
    const MODE_KEY = 'session-tree.sidebar.v1'
    /** 'tree' = the tree replaces the sidebar's Workspaces list (default); 'classic' = the shipped list. */
    const modeStore = (() => {
      const read = () => {
        try { return window.localStorage.getItem(MODE_KEY) === 'classic' ? 'classic' : 'tree' } catch { return 'tree' }
      }
      let mode = read()
      const listeners = new Set()
      return {
        get: () => mode,
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
        set: (next) => {
          mode = next
          try { window.localStorage.setItem(MODE_KEY, next) } catch { /* ignore */ }
          listeners.forEach((listener) => listener())
        },
      }
    })()
    /** Mount or unmount the sidebar tree and remember the choice (set in apply). */
    let setSidebarMode = (mode) => { modeStore.set(mode) }

    // ───────────────────────────── delete controller ─────────────────────────────
    let titleLookup = () => null
    /** Whether any of `ids` is shown in the main view, and which workspace owns them (set in apply). */
    let inspectView = () => ({ open: false, workspaceId: null })
    /** Move the main view off a session that no longer exists (set in apply). */
    let leaveView = () => {}

    const controller = (() => {
      let state = { open: false, sessionId: null, title: '', phase: 'idle', plan: null, message: null, doneCount: 0, hiddenCount: 0 }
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
          set({ open: true, sessionId, title: title || '', phase: 'loading', plan: null, message: null, doneCount: 0, hiddenCount: 0 })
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
            // The host pruned the deleted sessions' links; refresh so the tree forgets them.
            void linkStore.reload()
            const hidden = body.registry && Array.isArray(body.registry.hidden) ? body.registry.hidden.length : 0
            set({ phase: 'done', doneCount: body.removed.length, hiddenCount: hidden, message: null })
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

    // ───────────────────────────── sub-session links ─────────────────────────────
    /** The host's { childId: parentId } map, read live by the tree and reloaded after a change. */
    const linkStore = (() => {
      let links = {}
      const listeners = new Set()
      const set = (next) => { links = next || {}; listeners.forEach((l) => l()) }
      return {
        get: () => links,
        subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
        /** Replace the cached map directly (used by the tests; the app always goes through the host). */
        set,
        /** Re-read the recorded links from the host; failures leave the last-known map in place. */
        async reload() {
          try {
            const response = await fetch(LINKS_URL, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
            const body = await response.json().catch(() => null)
            if (body && body.ok === true) set(body.links)
          } catch { /* the tree still draws the host parent links; retry on the next action */ }
        },
        /** Record `childId` as a sub-session of `parentId` and update the cached map from the response. */
        async add(parentId, childId) {
          const response = await fetch(LINK_URL, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-session-tree-intent': 'link' },
            body: JSON.stringify({ parentId, childId }),
          })
          const body = await response.json().catch(() => null)
          if (!body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${response.status}`)
          if (body.links) set(body.links)
          return body
        },
        /** Move `childId` under `parentId`; a null parent detaches it back to top level. */
        async move(parentId, childId) {
          const response = await fetch(LINK_URL, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-session-tree-intent': 'link' },
            body: JSON.stringify({ parentId: parentId === undefined ? null : parentId, childId, move: true }),
          })
          const body = await response.json().catch(() => null)
          if (!body || body.ok !== true) throw new Error((body && body.error) || `HTTP ${response.status}`)
          if (body.links) set(body.links)
          return body
        },
      }
    })()

    // ───────────────────────────── finished answers ─────────────────────────────
    /**
     * Remembers sessions whose answer FINISHED while you were not looking at them:
     * a session seen running in one list snapshot and idle in the next earns a green dot.
     * The mark clears when you open the session (it is retained by the main view), when it
     * starts working again, or when it disappears. Survives a reload via localStorage.
     */
    const doneStore = (() => {
      let running = new Set()
      let done = new Set()
      try {
        const raw = JSON.parse(window.localStorage.getItem(DONE_KEY) || 'null')
        if (Array.isArray(raw)) done = new Set(raw.filter((id) => typeof id === 'string'))
      } catch { /* private mode or corrupt value: start without marks */ }
      const listeners = new Set()
      /** Fold one session-list snapshot in. Idempotent, so every view may call it on every change. */
      function sync(sessions) {
        const byId = (sessions && sessions.byId) || {}
        const nowRunning = new Set(Object.keys(byId).filter((id) => byId[id].running === true))
        const opened = new Set(Object.keys(byId).filter((id) => byId[id].retainedBy && byId[id].retainedBy.mainView > 0))
        let changed = false
        for (const id of running) {
          if (nowRunning.has(id) || opened.has(id) || !byId[id]) continue
          if (!done.has(id)) { done.add(id); changed = true }
        }
        for (const id of [...done]) {
          if (!byId[id] || nowRunning.has(id) || opened.has(id)) { done.delete(id); changed = true }
        }
        running = nowRunning
        if (changed) {
          done = new Set(done) // a fresh reference so useSyncExternalStore sees the change
          try { window.localStorage.setItem(DONE_KEY, JSON.stringify([...done])) } catch { /* ignore */ }
          listeners.forEach((l) => l())
        }
      }
      return { sync, get: () => done, subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) } }
    })()

    // ───────────────────────────── rename ─────────────────────────────
    /** The rename controller: mirrors the shipped dialog over the same host call. */
    const renamer = (() => {
      let state = { open: false, sessionId: null, title: '', draft: '', phase: 'idle', error: null }
      const listeners = new Set()
      const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
      return {
        getState: () => state,
        subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
        open(sessionId, title) { set({ open: true, sessionId, title: title || '', draft: title || '', phase: 'idle', error: null }) },
        setDraft(draft) { set({ draft }) },
        close() { if (state.phase !== 'pending') set({ open: false }) },
        async confirm() {
          const title = state.draft.trim()
          if (state.phase === 'pending' || !state.sessionId || title === '') return
          const sessionId = state.sessionId
          set({ phase: 'pending', error: null })
          try {
            await renameSession(sessionId, title)
            set({ open: false })
          } catch (error) {
            set({ phase: 'error', error: String((error && error.message) || error) })
          }
        },
      }
    })()
    const useRenamer = () => useSyncExternalStore(renamer.subscribe, renamer.getState)

    // ───────────────────────────── workspace management ─────────────────────────────
    /**
     * Add / rename / remove workspaces — the three things only the classic list could do, so the
     * tree replaces it completely. One small dialog controller covers all three modes.
     * Removing deregisters the workspace with the Host; files and session logs stay on disk.
     */
    const workspacer = (() => {
      let state = { open: false, mode: 'add', workspaceId: null, title: '', draft: '', phase: 'idle', error: null }
      const listeners = new Set()
      const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
      return {
        getState: () => state,
        subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
        openAdd() { set({ open: true, mode: 'add', workspaceId: null, title: '', draft: '', phase: 'idle', error: null }) },
        openRename(workspaceId, title) { set({ open: true, mode: 'rename', workspaceId, title: title || '', draft: title || '', phase: 'idle', error: null }) },
        openDelete(workspaceId, title) { set({ open: true, mode: 'delete', workspaceId, title: title || '', draft: '', phase: 'idle', error: null }) },
        setDraft(draft) { set({ draft }) },
        close() { if (state.phase !== 'pending') set({ open: false }) },
        async confirm() {
          const { mode, workspaceId } = state
          const value = state.draft.trim()
          if (state.phase === 'pending') return
          if (mode !== 'delete' && value === '') return
          if (mode !== 'add' && !workspaceId) return
          set({ phase: 'pending', error: null })
          try {
            if (mode === 'rename') await host.workspaces.rename(workspaceId, value)
            else if (mode === 'add') await host.workspaces.create({ path: value })
            else await host.workspaces.delete(workspaceId)
            set({ open: false })
          } catch (error) {
            set({ phase: 'error', error: String((error && error.message) || error) })
          }
        },
      }
    })()
    const useWorkspacer = () => useSyncExternalStore(workspacer.subscribe, workspacer.getState)

    // ───────────────────────────── move between sessions ─────────────────────────────
    /** The move controller: pick a new parent for one ordinary session; the links file follows. */
    const mover = (() => {
      let state = { open: false, sessionId: null, title: '', candidates: [], selected: null, phase: 'idle', error: null }
      const listeners = new Set()
      const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()) }
      return {
        getState: () => state,
        subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
        open(sessionId, title, candidates) { set({ open: true, sessionId, title: title || '', candidates: candidates || [], selected: null, phase: 'idle', error: null }) },
        select(selected) { set({ selected }) },
        close() { if (state.phase !== 'pending') set({ open: false }) },
        async confirm() {
          const { sessionId, selected, phase } = state
          if (phase === 'pending' || !sessionId || !selected) return
          set({ phase: 'pending', error: null })
          try {
            await linkStore.move(selected, sessionId)
            set({ open: false })
          } catch (error) {
            set({ phase: 'error', error: String((error && error.message) || error) })
          }
        },
      }
    })()
    const useMover = () => useSyncExternalStore(mover.subscribe, mover.getState)

    /**
     * Rename without opening the session's history, exactly as the shipped sidebar does:
     * borrow a short-lived session reference and call its `rename`. Throws on rejection.
     */
    async function renameSession(sessionId, title) {
      const result = await host.sessions.using(sessionId, { source: 'session-tree' }, (reference) => reference.binding.session.rename(title))
      if (!result || result.ok !== true) throw new Error((result && result.error && result.error.message) || 'rename rejected')
    }

    /**
     * Create a sub-session: fork the parent so the child starts with its full context, record the
     * link, then open the child. The fork is an ordinary session, so it appears at top level in the
     * host list; only our link nests it under the parent.
     */
    async function createSubSession(parentId) {
      const childId = await host.sessions.fork({ sessionId: parentId, increaseTitle: true })
      try {
        await linkStore.add(parentId, childId)
      } catch (error) {
        // The child exists regardless; open it, then report the link failure with a typed error.
        host.open(childId)
        const wrapped = new Error(String((error && error.message) || error))
        wrapped.subsessionLink = true
        throw wrapped
      }
      host.open(childId)
      return childId
    }

    /** A plain branch of the session — the standard "Fork session": fork, then land in the branch. */
    async function forkSession(sessionId) {
      const childId = await host.sessions.fork({ sessionId, increaseTitle: true })
      host.open(childId)
      return childId
    }

    /** What a rejected fork says back; the migration hint mirrors the standard UI's wording. */
    function forkMessage(error) {
      if (error && error.rpcError && error.rpcError.code === 'session/migration-required') return t('error.forkRequiresOpen')
      return subSessionMessage(error)
    }

    /** Read one parent's digest from the host; any failure means "brief from the list alone". */
    async function knowledgeFor(sessionId) {
      try {
        const response = await fetch(`${KNOWLEDGE_URL}?sessionId=${encodeURIComponent(sessionId)}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        const body = await response.json().catch(() => null)
        return body && body.ok === true ? body.knowledge : null
      } catch {
        return null
      }
    }

    /** The briefing an empty sub-session receives: what the parent was, did and still means. */
    function buildBriefing(parentId, parentTitle, knowledge) {
      const title = (knowledge && knowledge.title) || parentTitle || parentId
      const lines = [
        `You are a new sub-session of the session "${title}". Your own transcript starts empty; this briefing is your only knowledge of the parent session.`,
        '',
        `Parent session id: ${parentId}`,
      ]
      if (knowledge && knowledge.workingDirectory) lines.push(`Parent workspace folder: ${knowledge.workingDirectory}`)
      if (knowledge && knowledge.goal) lines.push(`Parent goal: ${knowledge.goal}`)
      const turns = (knowledge && knowledge.turns) || []
      if (turns.length > 0) {
        lines.push('', 'What happened in the parent session (most recent turns, each abbreviated):')
        turns.forEach((turn, index) => {
          lines.push(`${index + 1}. User: ${turn.prompt || '(no text)'}`)
          if (turn.response) lines.push(`   Assistant: ${turn.response}`)
        })
      }
      const todos = (knowledge && knowledge.todos) || []
      if (todos.length > 0) {
        lines.push('', 'Tasks the parent was tracking:')
        for (const todo of todos) lines.push(`- [${todo.status || 'open'}] ${todo.content}`)
        if (knowledge.todosTruncated) lines.push(`- …and ${knowledge.todosTruncated} more`)
      }
      lines.push(
        '',
        'The parent still exists: ask the user to open it, or look it up by the id above, whenever this summary is not enough.',
        "Do not start any work from this briefing alone: acknowledge it in one or two sentences and wait for the user's request.",
      )
      return lines.join('\n')
    }

    /** Queue the briefing as the child's first message, without opening its history first. */
    async function sendBriefing(sessionId, text) {
      const result = await host.sessions.using(sessionId, { source: 'session-tree' }, (reference) => reference.binding.session.prompt([{ type: 'text', text }], 'queue'))
      if (!result || result.ok !== true) throw new Error((result && result.error && result.error.message) || 'briefing rejected')
    }

    /**
     * Create an EMPTY sub-session: a fresh session in the parent's workspace, linked under the
     * parent, seeded with a single briefing — the parent's cached outline and todos, not its
     * transcript. The child starts its own clean context with the parent's knowledge.
     */
    async function createKnowledgeSubSession(parentId, parentTitle, workspaceId) {
      const childId = await host.sessions.create(workspaceId ? { workspaceId } : {})
      try {
        await linkStore.add(parentId, childId)
      } catch (error) {
        host.open(childId)
        const wrapped = new Error(String((error && error.message) || error))
        wrapped.subsessionLink = true
        throw wrapped
      }
      const briefing = buildBriefing(parentId, parentTitle, await knowledgeFor(parentId))
      try {
        await sendBriefing(childId, briefing)
      } catch (error) {
        host.open(childId)
        const wrapped = new Error(String((error && error.message) || error))
        wrapped.subsessionBriefing = true
        throw wrapped
      }
      host.open(childId)
      return childId
    }

    /** Which workspace owns a top-level session id (linked children stay in their workspace's list). */
    function workspaceIdFor(workspaces, sessionId) {
      for (const ws of (workspaces && workspaces.items) || []) {
        if ((ws.sessionIds || []).includes(sessionId)) return ws.workspaceId
      }
      return undefined
    }

    /** Notice text for a failed sub-session: link and briefing failures have their own wording. */
    const subSessionMessage = (error) => {
      const message = String((error && error.message) || error)
      if (error && error.subsessionLink) return t('error.link', { message })
      if (error && error.subsessionBriefing) return t('error.briefing', { message })
      return t('error.action', { message })
    }

    /**
     * A small self-contained modal. The host's own UI primitives are deliberately not used: that package changes
     * between DSH versions, and a missing export there would stop this whole plugin from loading.
     * Backdrop click and Escape close it, Tab stays inside, focus returns to where it came from.
     */
    function ModalLite({ open, onClose, title, closeLabel, footer, children }) {
      const ref = useRef(null)
      useEffect(() => {
        if (!open) return undefined
        const node = ref.current
        const opener = document.activeElement
        const focusables = () => [...node.querySelectorAll('button, input, [href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled)
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          } else if (event.key === 'Tab') {
            const items = focusables()
            if (items.length === 0) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }
        node.addEventListener('keydown', onKey)
        // Focus the dialog itself (so a stray Enter cannot hit a button) unless the dialog
        // asks for a specific control — e.g. the rename input, focused and selected.
        const autofocus = node.querySelector('[data-modal-autofocus]')
        if (autofocus) {
          autofocus.focus()
          if (typeof autofocus.select === 'function') autofocus.select()
        } else node.focus()
        return () => {
          node.removeEventListener('keydown', onKey)
          if (opener && typeof opener.focus === 'function') opener.focus()
        }
      }, [open, onClose])
      if (!open) return null
      return ReactDOM.createPortal(
        h(
          'div',
          { className: 'st-modal-backdrop', onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
          h(
            'div',
            { ref, className: 'st-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabIndex: -1 },
            h(
              'div',
              { className: 'st-modal-head' },
              h('h2', { className: 'st-modal-title' }, title),
              h(
                'button',
                { type: 'button', className: 'st-hbtn', 'aria-label': closeLabel, title: closeLabel, onClick: onClose },
                h('svg', { ...iconProps, width: 14, height: 14 }, h('path', { d: 'M4 4l8 8M12 4l-8 8' })),
              ),
            ),
            h('div', { className: 'st-modal-body' }, children),
            footer ? h('div', { className: 'st-modal-foot' }, footer) : null,
          ),
        ),
        document.body,
      )
    }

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
      else if (s.phase === 'done') {
        body = [
          h('p', { key: 'done' }, t('dialog.done', { count: s.doneCount })),
          s.hiddenCount > 0 ? h('p', { key: 'hidden', className: 'st-note-line' }, t('dialog.doneHidden', { count: s.hiddenCount })) : null,
        ]
      }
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
        ModalLite,
        { open: true, onClose: busy ? () => {} : controller.cancel, title: t('dialog.title'), closeLabel: t('dialog.close'), footer },
        h('div', { className: 'st-dlg' }, body),
      )
    }

    /** The rename modal: one input, Enter or the button applies it, errors stay inside. */
    function RenameDialog() {
      const s = useRenamer()
      const trimmed = s.draft.trim()
      const confirm = () => { if (s.phase !== 'pending' && trimmed !== '') renamer.confirm() }
      const footer = h(
        'div',
        { className: 'st-foot' },
        h('button', { type: 'button', className: 'st-btn', onClick: renamer.close, disabled: s.phase === 'pending' }, t('dialog.cancel')),
        h(
          'button',
          { type: 'button', className: 'st-btn', onClick: confirm, disabled: s.phase === 'pending' || trimmed === '' },
          s.phase === 'pending' ? t('rename.pending') : t('rename.confirm'),
        ),
      )
      return h(
        ModalLite,
        { open: s.open, onClose: renamer.close, title: t('rename.title'), closeLabel: t('dialog.close'), footer },
        h(
          'div',
          { className: 'st-dlg' },
          h('input', {
            className: 'st-rename',
            type: 'text',
            value: s.draft,
            'aria-label': t('rename.field'),
            'data-modal-autofocus': true,
            disabled: s.phase === 'pending',
            onChange: (event) => renamer.setDraft(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); confirm() } },
          }),
          s.error !== null ? h('div', { className: 'st-err', role: 'alert' }, s.error) : null,
        ),
      )
    }

    /** The move modal: the allowed new parents as a single-choice list; errors stay inside. */
    function MoveDialog() {
      const s = useMover()
      if (!s.open) return null
      const busy = s.phase === 'pending'
      const footer = h(
        'div',
        { className: 'st-foot' },
        h('button', { type: 'button', className: 'st-btn', onClick: mover.close, disabled: busy }, t('dialog.cancel')),
        h(
          'button',
          { type: 'button', className: 'st-btn', onClick: mover.confirm, disabled: busy || s.selected === null },
          busy ? t('move.pending') : t('move.confirm'),
        ),
      )
      return h(
        ModalLite,
        { open: true, onClose: busy ? () => {} : mover.close, title: t('move.title'), closeLabel: t('dialog.close'), footer },
        h(
          'div',
          { className: 'st-dlg' },
          h('p', { key: 'prompt' }, t('move.prompt', { title: s.title })),
          s.candidates.length === 0
            ? h('p', { key: 'none', className: 'st-note-line' }, t('move.none'))
            : h(
              'div',
              { key: 'list', className: 'st-pick', role: 'radiogroup', 'aria-label': t('move.title') },
              s.candidates.map((candidate) => h(
                'button',
                {
                  key: candidate.id,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': s.selected === candidate.id,
                  className: 'st-pickitem',
                  'data-selected': s.selected === candidate.id ? 'true' : 'false',
                  disabled: busy,
                  onClick: () => mover.select(candidate.id),
                },
                candidate.title,
              )),
            ),
          s.error !== null ? h('div', { className: 'st-err', role: 'alert' }, s.error) : null,
        ),
      )
    }

    // ──────────────────────────── workspace dialogs ────────────────────────────
    /** Add / rename / remove one workspace; the mode picks the body, the error stays inside. */
    function WorkspaceDialog() {
      const s = useWorkspacer()
      if (!s.open) return null
      const busy = s.phase === 'pending'
      const title = s.mode === 'rename' ? t('ws.rename.title') : s.mode === 'add' ? t('ws.add.title') : t('ws.delete.title')
      const confirmLabel = s.mode === 'rename' ? t('ws.action.rename') : s.mode === 'add' ? t('ws.action.add') : t('ws.action.remove')
      const footer = h(
        'div',
        { className: 'st-foot' },
        h('button', { type: 'button', className: 'st-btn', onClick: workspacer.close, disabled: busy }, t('dialog.cancel')),
        s.mode === 'delete'
          ? h('button', { type: 'button', className: 'st-btn', 'data-danger': 'true', onClick: workspacer.confirm, disabled: busy }, confirmLabel)
          : h('button', { type: 'button', className: 'st-btn', onClick: workspacer.confirm, disabled: busy || s.draft.trim() === '' }, confirmLabel),
      )
      return h(
        ModalLite,
        { open: true, onClose: busy ? () => {} : workspacer.close, title, closeLabel: t('dialog.close'), footer },
        h(
          'div',
          { className: 'st-dlg' },
          s.mode === 'delete'
            ? [h('p', { key: 'prompt' }, t('ws.delete.prompt', { title: s.title })), h('p', { key: 'note', className: 'st-note-line' }, t('ws.delete.note'))]
            : h('input', {
              className: 'st-rename',
              type: 'text',
              value: s.draft,
              'aria-label': s.mode === 'add' ? t('ws.field.path') : t('ws.field.name'),
              placeholder: s.mode === 'add' ? t('ws.add.placeholder') : undefined,
              'data-modal-autofocus': true,
              disabled: busy,
              onChange: (event) => workspacer.setDraft(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); workspacer.confirm() } },
            }),
          s.error !== null ? h('div', { className: 'st-err', role: 'alert' }, s.error) : null,
        ),
      )
    }

    // ───────────────────────────── shipped-menu entry ─────────────────────────────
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

    // ─────────────────────── shipped-menu entries, part two ───────────────────────
    // The classic list stays useful: the tree's own actions ride along in the shipped
    // session menu, right above the delete entry. Each decides from the live snapshots
    // whether it applies to its row, and says so with null when it does not.

    /** A one-line toast for actions run outside the tree views, where no notice bar is mounted. */
    const flashStore = (() => {
      let state = { message: null }
      let timer = null
      const listeners = new Set()
      const set = (message) => { state = { message }; listeners.forEach((l) => l()) }
      return {
        get: () => state,
        subscribe: (l) => { listeners.add(l); return () => listeners.delete(l) },
        show(message) {
          set(String(message))
          if (timer !== null) clearTimeout(timer)
          timer = setTimeout(() => { timer = null; set(null) }, 7000)
        },
      }
    })()
    function FlashToast() {
      const state = useSyncExternalStore(flashStore.subscribe, flashStore.get)
      if (state.message === null) return null
      return h('div', { className: 'st-toast', role: 'status' }, state.message)
    }

    const BranchIcon = () => h('svg', iconProps, h('path', { d: 'M4.3 4.4V11.6M11.7 4.2v1.1a2.9 2.9 0 0 1-2.9 2.9H5.9' }), h('circle', { cx: 4.3, cy: 13.1, r: 1.5 }), h('circle', { cx: 4.3, cy: 2.9, r: 1.5 }), h('circle', { cx: 11.7, cy: 2.7, r: 1.2 }))
    const DocIcon = () => h('svg', iconProps, h('path', { d: 'M4 2.2h5l3 3v8.6H4zM9 2.2v3h3M6.2 8h3.6M6.2 10.4h3.6' }))
    const MoveIcon = () => h('svg', iconProps, h('path', { d: 'M3 2.8v4.5a2.6 2.6 0 0 0 2.6 2.6h7.9M11 7.4l3 2.5-3 2.5' }))
    const RemoveLinkIcon = () => h('svg', iconProps, h('path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }))

    /** One plain (non-danger) entry of the shipped session menu; it closes the menu before acting. */
    function ShippedMenuItem({ useMenuOpenState, label, icon, run }) {
      const [, setMenuOpen] = useMenuOpenState()
      return h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          className: 'st-shipitem-plain',
          onClick: () => {
            setMenuOpen(false)
            run()
          },
        },
        h('span', { className: 'st-shipicon' }, icon),
        h('span', null, label),
      )
    }

    /** A row is a plain workspace session when its workspace lists it, it is not archived, and the host does not parent it (sub-agents are not ours to nest). */
    const isLiveWorkspaceSession = (workspaces, sessions, sessionId) =>
      ((workspaces && workspaces.items) || []).some((ws) => (ws.sessionIds || []).includes(sessionId)) &&
      !((workspaces && workspaces.archivedSessionIds) || []).includes(sessionId) &&
      !(((sessions && sessions.byId) || {})[sessionId] || {}).parentId

    function SubSessionMenuItem({ sessionId, useMenuOpenState }) {
      const workspaces = useStore(host.workspaces.list)
      const sessions = useStore(host.sessions.list)
      if (!isLiveWorkspaceSession(workspaces, sessions, sessionId)) return null
      return h(ShippedMenuItem, {
        useMenuOpenState,
        label: t('menu.subsession'),
        icon: BranchIcon(),
        run: () => createSubSession(sessionId).catch((error) => flashStore.show(subSessionMessage(error))),
      })
    }

    function SubSessionSummaryMenuItem({ sessionId, displayTitle, useMenuOpenState }) {
      const workspaces = useStore(host.workspaces.list)
      const sessions = useStore(host.sessions.list)
      if (!isLiveWorkspaceSession(workspaces, sessions, sessionId)) return null
      return h(ShippedMenuItem, {
        useMenuOpenState,
        label: t('menu.subsessionSummary'),
        icon: DocIcon(),
        run: () => createKnowledgeSubSession(sessionId, displayTitle, workspaceIdFor(workspaces, sessionId)).catch((error) => flashStore.show(subSessionMessage(error))),
      })
    }

    function MoveUnderMenuItem({ sessionId, displayTitle, useMenuOpenState }) {
      const workspaces = useStore(host.workspaces.list)
      const sessions = useStore(host.sessions.list)
      const links = useSyncExternalStore(linkStore.subscribe, linkStore.get)
      if (!isLiveWorkspaceSession(workspaces, sessions, sessionId)) return null
      return h(ShippedMenuItem, {
        useMenuOpenState,
        label: t('menu.moveUnder'),
        icon: MoveIcon(),
        run: () => mover.open(sessionId, displayTitle, moveCandidates(sessionId, sessions, links, workspaces.archivedSessionIds)),
      })
    }

    function DetachMenuItem({ sessionId, useMenuOpenState }) {
      const links = useSyncExternalStore(linkStore.subscribe, linkStore.get)
      if (links[sessionId] === undefined) return null
      return h(ShippedMenuItem, {
        useMenuOpenState,
        label: t('menu.detach'),
        icon: RemoveLinkIcon(),
        run: () => linkStore.move(null, sessionId).catch((error) => flashStore.show(String((error && error.message) || error))),
      })
    }

    /** The way back: while the classic list is showing, the session menu offers the tree again. */
    function ToTreeMenuItem({ useMenuOpenState }) {
      const mode = useSyncExternalStore(modeStore.subscribe, modeStore.get)
      if (mode === 'tree') return null
      return h(ShippedMenuItem, {
        useMenuOpenState,
        label: t('menu.showTree'),
        icon: PanelIcon({ size: 14 }),
        run: () => setSidebarMode('tree'),
      })
    }

    // ───────────────────────────── tree page ─────────────────────────────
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

    /** A small popup menu. `menu` = { x, y, items: [{ label, run, danger? }] }. */
    /**
     * "Stop the work and archive?" confirmation — shared by the sidebar and the page tree, which
     * both first try a plain archive and land here when the host reports the session is active.
     */
    function StopArchiveDialog({ node, onClose, onConfirm }) {
      return h(
        ModalLite,
        {
          open: true,
          onClose,
          title: t('archive.stopTitle'),
          closeLabel: t('dialog.close'),
          footer: h(
            'div',
            { className: 'st-foot' },
            h('button', { type: 'button', className: 'st-btn', onClick: onClose }, t('dialog.cancel')),
            h('button', { type: 'button', className: 'st-btn', 'data-danger': 'true', onClick: () => onConfirm(node.id) }, t('archive.confirm')),
          ),
        },
        h('div', { className: 'st-dlg' }, h('p', null, t('archive.stopText', { title: node.title }))),
      )
    }

    function ContextMenu({ menu, onClose }) {
      const ref = useRef(null)
      useEffect(() => {
        const away = (event) => { if (ref.current && !ref.current.contains(event.target)) onClose() }
        const key = (event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }
        document.addEventListener('mousedown', away, true)
        document.addEventListener('keydown', key, true)
        window.addEventListener('blur', onClose)
        window.addEventListener('resize', onClose)
        // No scroll listener on purpose: the host's own sidebar scroll area fires scroll events by itself
        // whenever its live footer re-lays-out, which used to close this menu while it was being used.
        const node = ref.current
        const previous = document.activeElement // the row the menu was opened from
        const first = node && node.querySelector('button')
        if (first) first.focus()
        return () => {
          document.removeEventListener('mousedown', away, true)
          document.removeEventListener('keydown', key, true)
          window.removeEventListener('blur', onClose)
          window.removeEventListener('resize', onClose)
          // Give focus back to the row, unless the user already moved it somewhere on purpose. A dialog that opens
          // right after (Delete…) then remembers the row too, and returns to it when it closes.
          const now = document.activeElement
          if (previous && previous.isConnected && typeof previous.focus === 'function' && (!now || now === document.body || (node && node.contains(now)))) previous.focus()
        }
      }, [onClose])
      const onKeyDown = (event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const items = [...ref.current.querySelectorAll('button')]
        const at = items.indexOf(document.activeElement)
        items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }
      const left = Math.max(4, Math.min(menu.x, window.innerWidth - 230))
      const top = Math.max(4, Math.min(menu.y, window.innerHeight - (menu.items.length * 34 + 14)))
      return ReactDOM.createPortal(
        h(
          'div',
          { ref, className: 'st-menu', role: 'menu', style: { left, top }, onKeyDown },
          menu.items.map((item, index) => h(
            'button',
            {
              key: index,
              type: 'button',
              role: 'menuitem',
              className: 'st-menuitem',
              'data-danger': item.danger ? 'true' : undefined,
              onClick: () => { onClose(); item.run() },
            },
            item.label,
          )),
        ),
        document.body,
      )
    }

    function TreeRow({ node, depth, ctx, menuId, onMenu }) {
      const uiState = useSyncExternalStore(ui.subscribe, ui.get)
      const hasChildren = node.children.length > 0
      // The hover flyout shows the whole tree at once (ctx.allOpen); the sidebar tree and the
      // page collapse branches through the shared open-sessions list.
      const allOpen = ctx.allOpen === true
      const open = hasChildren && (allOpen || node.forceOpen || uiState.openSessions.includes(node.id))
      const toggle = () => ui.toggle('openSessions', node.id)
      const isSub = depth > 0
      const compact = ctx.compact === true
      const onKeyDown = (event) => {
        if (event.key === 'Enter') { event.preventDefault(); ctx.open(node) }
        // Only a real workspace session can be deleted (a linked child included); a sub-agent
        // row would stay listed by its parent, so it offers nothing.
        else if (event.key === 'Delete' && node.top) { event.preventDefault(); ctx.remove(node) }
        else if (event.key === 'ArrowRight' && hasChildren && !open) { event.preventDefault(); toggle() }
        else if (event.key === 'ArrowLeft' && hasChildren && open) { event.preventDefault(); toggle() }
        else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          const box = event.currentTarget.getBoundingClientRect()
          onMenu({ node, depth, x: box.left + 24, y: box.bottom })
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
            'data-selected': node.selected ? 'true' : 'false',
            style: { paddingLeft: compact ? 10 + depth * 14 : 8 + (depth + 1) * 18 },
            onClick: () => ctx.open(node),
            onKeyDown,
            onContextMenu: (event) => { event.preventDefault(); onMenu({ node, depth, x: event.clientX, y: event.clientY }) },
          },
          hasChildren
            ? allOpen
              ? h('span', { className: 'st-chev', 'aria-hidden': 'true' }, Chevron(true))
              : h(
                'span',
                { onClick: (event) => { event.stopPropagation(); toggle() }, role: 'button', 'aria-label': open ? t('row.collapse') : t('row.expand') },
                Chevron(open),
              )
            : h('span', { className: 'st-chev', 'aria-hidden': 'true' }),
          // Spinner while the session (or, when collapsed, something inside it) is working;
          // a green dot for an answer that finished while you were elsewhere. Needing YOU is not
          // shown here — it gets the big "!" marker right of the name instead.
          node.running || (!open && node.anyRunning)
            ? h('span', { className: 'st-spin', role: 'img', 'aria-label': t('row.running'), title: t('row.running') })
            : node.done
              ? h('span', { className: 'st-dot st-dot-done', role: 'img', 'aria-label': t('row.done'), title: t('row.done') })
              : h('span', { className: 'st-dot' }),
          h('span', { className: 'st-rowname', title: node.title }, node.title),
          node.waiting !== '' || (!open && node.anyWaiting) ? waitBadge(waitLabel(node)) : null,
          node.top && !node.archived && ctx.pin
            ? h(
              'button',
              {
                type: 'button',
                className: 'st-star',
                'data-pinned': node.pinned ? 'true' : 'false',
                'aria-pressed': node.pinned ? 'true' : 'false',
                title: node.pinned ? t('menu.unpin') : t('menu.pin'),
                'aria-label': node.pinned ? t('menu.unpin') : t('menu.pin'),
                onClick: (event) => { event.stopPropagation(); ctx.pin(node) },
              },
              '★',
            )
            : node.pinned ? h('span', { className: 'st-pin', title: t('row.pinned') }, '★') : null,
          node.descendants > 0
            ? h('span', { className: 'st-badge', title: t('row.sub', { count: node.descendants }) }, node.descendants)
            : null,
          ctx.time ? h('span', { className: 'st-time', title: t('time.branch') }, ctx.time(node)) : null,
          !compact && node.top
            ? h(
              'button',
              {
                type: 'button',
                className: 'st-iconbtn',
                title: t('row.delete'),
                'aria-label': t('row.delete'),
                onClick: (event) => { event.stopPropagation(); ctx.remove(node) },
              },
              TrashIcon(),
            )
            : null,
        ),
        open
          ? h('div', { role: 'group' }, node.children.map((child) => h(TreeRow, { key: child.id, node: child, depth: depth + 1, ctx, menuId, onMenu })))
          : null,
      )
    }

    /**
     * One line of the sidebar's "Happening now": a session from any workspace that is working,
     * finished unseen or open in the main view. Flat on purpose — it stands outside its tree.
     */
    function NowRow({ node, ctx, menuId, onMenu }) {
      return h(
        'div',
        {
          className: 'st-row',
          role: 'treeitem',
          tabIndex: 0,
          'aria-level': 1,
          'data-selected': node.selected ? 'true' : 'false',
          'data-menu': menuId === node.id ? 'true' : 'false',
          style: { paddingLeft: 10 },
          onClick: () => ctx.open(node),
          onKeyDown: (event) => {
            if (event.key === 'Enter') { event.preventDefault(); ctx.open(node) }
            else if (event.key === 'Delete' && node.top) { event.preventDefault(); ctx.remove(node) }
            else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault()
              const box = event.currentTarget.getBoundingClientRect()
              onMenu({ node, depth: 0, x: box.left + 24, y: box.bottom })
            }
          },
          onContextMenu: (event) => { event.preventDefault(); onMenu({ node, depth: 0, x: event.clientX, y: event.clientY }) },
        },
        h('span', { className: 'st-chev', 'aria-hidden': 'true' }),
        node.running
          ? h('span', { className: 'st-spin', role: 'img', 'aria-label': t('row.running'), title: t('row.running') })
          : node.done
            ? h('span', { className: 'st-dot st-dot-done', role: 'img', 'aria-label': t('row.done'), title: t('row.done') })
            : h('span', { className: 'st-dot' }),
        h('span', { className: 'st-rowname', title: node.title }, node.title),
        node.waiting !== '' || node.anyWaiting ? waitBadge(waitLabel(node)) : null,
        h('span', { className: 'st-wstag', title: node.wsTitle }, node.wsTitle),
        node.top && !node.archived && ctx.pin
          ? h(
            'button',
            {
              type: 'button',
              className: 'st-star',
              'data-pinned': node.pinned ? 'true' : 'false',
              'aria-pressed': node.pinned ? 'true' : 'false',
              title: node.pinned ? t('menu.unpin') : t('menu.pin'),
              'aria-label': node.pinned ? t('menu.unpin') : t('menu.pin'),
              onClick: (event) => { event.stopPropagation(); ctx.pin(node) },
            },
            '★',
          )
          : node.pinned ? h('span', { className: 'st-pin', title: t('row.pinned') }, '★') : null,
        ctx.time ? h('span', { className: 'st-time', title: t('time.branch') }, ctx.time(node)) : null,
      )
    }

    function TreePage({ ctx }) {
      const workspaces = useStore(ctx.workspaces.list)
      const sessions = useStore(ctx.sessions.list)
      const uiState = useSyncExternalStore(ui.subscribe, ui.get)
      const links = useSyncExternalStore(linkStore.subscribe, linkStore.get)
      const now = useNow(60000)
      const [filter, setFilter] = useState('')
      const [menu, setMenu] = useState(null)
      const [notice, setNotice] = useState(null)
      const [stopArchive, setStopArchive] = useState(null)
      const fail = useCallback((error) => { setNotice(t('error.action', { message: String((error && error.message) || error) })) }, [])
      // Same archive path as the sidebar: plain archive, and the stop-and-archive confirmation when
      // the host says the session still has work in progress.
      const archive = useCallback(async (node) => {
        try {
          await host.workspaces.archiveSession(node.id)
        } catch (error) {
          const code = error && error.rpcError && error.rpcError.code
          if (code === 'workspace/session-active') setStopArchive(node)
          else fail(error)
        }
      }, [fail])
      useEffect(() => {
        if (notice === null) return undefined
        const id = setTimeout(() => setNotice(null), 7000)
        return () => clearTimeout(id)
      }, [notice])
      const closeMenu = useCallback(() => setMenu(null), [])
      const mode = useSyncExternalStore(modeStore.subscribe, modeStore.get)
      const openMenu = useCallback(({ node, x, y }) => {
        const items = [
          { label: t('menu.open'), run: () => ctx.open(node.id) },
          { label: t('menu.rename'), run: () => renamer.open(node.id, node.title) },
        ]
        // The standard session actions stay present: fork and pin for a live workspace session
        // (exactly when the shipped menu offers them), archive/unarchive, and copy id.
        if (node.top && !node.archived) items.push({ label: t('menu.fork'), run: () => forkSession(node.id).catch((error) => setNotice(forkMessage(error))) })
        if (node.top && !node.archived) items.push({
          label: node.pinned ? t('menu.unpin') : t('menu.pin'),
          run: () => { (node.pinned ? host.workspaces.unpinSession(node.id) : host.workspaces.pinSession(node.id)).catch(fail) },
        })
        if (node.top) items.push({
          label: node.archived ? t('menu.unarchive') : t('menu.archive'),
          run: () => { if (node.archived) host.workspaces.unarchiveSession(node.id).catch(fail); else archive(node) },
        })
        // Sub-sessions and delete apply to a real workspace session (including a linked child),
        // not to a sub-agent row, which only exists inside its parent's subtree.
        if (node.top && !node.archived) {
          items.push({ label: t('menu.subsession'), run: () => createSubSession(node.id).catch((error) => setNotice(subSessionMessage(error))) })
          items.push({ label: t('menu.subsessionSummary'), run: () => createKnowledgeSubSession(node.id, node.title, workspaceIdFor(workspaces, node.id)).catch((error) => setNotice(subSessionMessage(error))) })
          items.push({ label: t('menu.moveUnder'), run: () => mover.open(node.id, node.title, moveCandidates(node.id, sessions, links, workspaces.archivedSessionIds)) })
        }
        if (node.top && links[node.id] !== undefined) {
          items.push({ label: t('menu.detach'), run: () => linkStore.move(null, node.id).catch(fail) })
        }
        items.push({ label: t('menu.copyId'), run: () => copyText(node.id) })
        if (node.top) items.push({ label: t('menu.delete'), danger: true, run: () => controller.request(node.id, node.title) })
        setMenu({ id: node.id, x, y, items })
      }, [ctx, sessions, links, workspaces, fail, archive])

      const doneSet = useSyncExternalStore(doneStore.subscribe, doneStore.get)
      useEffect(() => { doneStore.sync(sessions) }, [sessions])
      const statuses = useStore(host.status || EMPTY_STATUS)
      const tree = useMemo(
        () => buildTree({ workspaces, sessions, archived: workspaces.archivedSessionIds, pinned: workspaces.pinnedSessionIds, filter, links, done: [...doneSet], waiting: waitingOf(statuses) }),
        [workspaces, sessions, filter, links, doneSet, statuses],
      )
      const rowCtx = useMemo(() => ({
        open: (node) => ctx.open(node.id),
        remove: (node) => controller.request(node.id, node.title),
        pin: (node) => { (node.pinned ? host.workspaces.unpinSession(node.id) : host.workspaces.pinSession(node.id)).catch(fail) },
        time: (node) => agoLabel(node.activeAt ?? node.updatedAt, now),
      }), [ctx, now, fail])

      const loading = workspaces.phase !== 'ready' || sessions.phase !== 'ready'
      const filtering = filter.trim() !== ''
      let content
      if (loading && tree.length === 0) content = h('div', { className: 'st-note', role: 'status' }, t('state.loading'))
      else if (tree.length === 0) content = h(
        'div',
        { className: 'st-note' },
        filtering ? t('state.noMatches') : t('state.noWorkspaces'),
        !filtering
          ? h('button', { type: 'button', className: 'st-btn', style: { marginTop: 8 }, onClick: () => workspacer.openAdd() }, t('side.addWorkspace'))
          : null,
      )
      else {
        content = h('div', { role: 'tree', 'aria-label': t('page.title') }, tree.map((ws) => {
          const wsOpen = filtering || !uiState.closedWorkspaces.includes(ws.id)
          const archivedOpen = filtering || uiState.openArchived.includes(ws.id)
          const row = (node) => h(TreeRow, { key: node.id, node, depth: 0, ctx: rowCtx, menuId: menu && menu.id, onMenu: openMenu })
          return h(
            'div',
            { key: ws.id, className: 'st-ws', role: 'none' },
            h(
              'button',
              {
                type: 'button',
                className: 'st-wshead',
                'aria-expanded': wsOpen,
                onClick: () => ui.toggle('closedWorkspaces', ws.id),
                onContextMenu: (event) => {
                  event.preventDefault()
                  setMenu({
                    id: `ws:${ws.id}`,
                    x: event.clientX,
                    y: event.clientY,
                    items: [
                      { label: t('menu.ws.rename'), run: () => workspacer.openRename(ws.id, ws.title) },
                      { label: t('menu.ws.remove'), danger: true, run: () => workspacer.openDelete(ws.id, ws.title) },
                      { label: t('menu.copyPath'), run: () => copyText(ws.path) },
                    ],
                  })
                },
              },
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
          h(
            'div',
            { className: 'st-head' },
            h('h2', { className: 'st-title' }, t('page.title')),
            h('button', { type: 'button', className: 'st-btn', onClick: () => workspacer.openAdd() }, t('side.addWorkspace')),
            mode === 'classic'
              ? h('button', { type: 'button', className: 'st-btn', onClick: () => setSidebarMode('tree') }, t('page.useSidebar'))
              : h('span', { className: 'st-hint' }, t('page.hint')),
          ),
          h('input', {
            className: 'st-search',
            type: 'search',
            value: filter,
            placeholder: t('search.placeholder'),
            'aria-label': t('search.placeholder'),
            onChange: (event) => setFilter(event.target.value),
          }),
          notice !== null ? h('div', { className: 'st-notice', role: 'alert' }, notice) : null,
          content,
        ),
        menu ? h(ContextMenu, { menu, onClose: closeMenu }) : null,
        stopArchive !== null
          ? h(StopArchiveDialog, {
            node: stopArchive,
            onClose: () => setStopArchive(null),
            onConfirm: (id) => { host.workspaces.archiveSession(id, { stopActivity: true }).catch(fail) },
          })
          : null,
      )
    }

    // ───────────────────────────── the sidebar variant ─────────────────────────────
    /** What the host gives us, filled in by apply(); the sidebar component reads it from here. */
    const host = { workspaces: null, sessions: null, status: null, open: () => {}, openWorkspace: () => {} }

    const iconProps = { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }
    const CloseIcon = () => h('svg', iconProps, h('path', { d: 'M4 4l8 8M12 4l-8 8' }))
    const ListIcon = () => h('svg', iconProps, h('path', { d: 'M3 4.5h10M3 8h10M3 11.5h10' }))
    const PlusIcon = () => h('svg', { ...iconProps, width: 13, height: 13 }, h('path', { d: 'M8 3.5v9M3.5 8h9' }))

    function useNow(intervalMs) {
      const [now, setNow] = useState(Date.now())
      useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs)
        return () => clearInterval(id)
      }, [intervalMs])
      return now
    }

    /** "5min", "3h", "2d", "3w" - the same compact style as the shipped list. */
    const agoLabel = (timestamp, now) => {
      if (!timestamp) return ''
      const minutes = Math.floor((now - timestamp) / 60000)
      if (minutes < 1) return '<1min'
      if (minutes < 60) return `${minutes}min`
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return `${hours}h`
      const days = Math.floor(hours / 24)
      return days < 14 ? `${days}d` : `${Math.floor(days / 7)}w`
    }

    const copyText = (text) => {
      try { void navigator.clipboard.writeText(text) } catch { /* clipboard may be unavailable */ }
    }

    /** If the tree ever fails to render, show why and offer the shipped list instead of a broken sidebar. */
    class SidebarBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      render() {
        if (this.state.error === null) return this.props.children
        const message = String((this.state.error && this.state.error.message) || this.state.error)
        return h(
          'div',
          { className: 'st-side' },
          h('div', { className: 'st-notice', role: 'alert' }, t('side.failed', { message })),
          h('button', { type: 'button', className: 'st-btn', style: { margin: '0 8px' }, onClick: () => setSidebarMode('classic') }, t('side.classic')),
        )
      }
    }

    /**
     * The hover panel of one workspace: searchable, scrollable, the whole nesting open and
     * click-through — the workspace's sessions beside the sidebar, working and freshly-finished
     * ones at the top. Rows are the same TreeRows as everywhere; opening a session closes the
     * flyout along the way.
     */
    function WorkspaceFlyout({ wsId, title, x, y, menuId, ctx, onMenu, onNew, onClose, onEnter, onLeave }) {
      const workspaces = useStore(host.workspaces.list)
      const sessions = useStore(host.sessions.list)
      const links = useSyncExternalStore(linkStore.subscribe, linkStore.get)
      const doneSet = useSyncExternalStore(doneStore.subscribe, doneStore.get)
      const statuses = useStore(host.status || EMPTY_STATUS)
      const [query, setQuery] = useState('')
      const [archOpen, setArchOpen] = useState(false)
      const one = { ...workspaces, items: ((workspaces && workspaces.items) || []).filter((ws) => ws.workspaceId === wsId) }
      const tree = buildTree({ workspaces: one, sessions, archived: workspaces.archivedSessionIds, pinned: workspaces.pinnedSessionIds, filter: query, links, done: [...doneSet], waiting: waitingOf(statuses), priority: true })
      const ws = tree.length > 0 ? tree[0] : null
      // Opening a session leaves the flyout; everything else keeps it in place.
      const flyCtx = { ...ctx, open: (node) => { onClose(); ctx.open(node) } }
      const row = (node) => h(TreeRow, { key: node.id, node, depth: 0, ctx: flyCtx, menuId, onMenu })
      const body = ws === null
        ? h('div', { className: 'st-note' }, query.trim() !== '' ? t('state.noMatches') : t('state.noSessions'))
        : [
          ws.top.length === 0 && ws.archived.length === 0 ? h('div', { key: 'none', className: 'st-note' }, t('state.noSessions')) : ws.top.map(row),
          ws.archived.length > 0
            ? h('button', { key: 'arch', type: 'button', className: 'st-archhead', 'aria-expanded': archOpen, onClick: () => setArchOpen(!archOpen) }, Chevron(archOpen), t('archived.heading', { count: ws.archived.length }))
            : null,
          archOpen ? ws.archived.map(row) : null,
        ]
      return h(
        'div',
        {
          className: 'st-side st-fly',
          role: 'dialog',
          'aria-label': title,
          style: { left: x, top: y },
          onMouseEnter: onEnter,
          onMouseLeave: onLeave,
          onKeyDown: (event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } },
        },
        h(
          'div',
          { className: 'st-flyhead' },
          h('span', { className: 'st-wsname' }, title),
          h('span', { className: 'st-count' }, ws === null ? 0 : ws.total),
          h('button', { type: 'button', className: 'st-hbtn', title: t('side.newHere'), 'aria-label': t('side.newHere'), onClick: onNew }, PlusIcon()),
          h('button', { type: 'button', className: 'st-hbtn', title: t('dialog.close'), 'aria-label': t('dialog.close'), onClick: onClose }, CloseIcon()),
        ),
        h('input', {
          className: 'st-search',
          type: 'search',
          autoFocus: true,
          value: query,
          placeholder: t('side.filter'),
          'aria-label': t('side.filter'),
          onChange: (event) => setQuery(event.target.value),
          onKeyDown: (event) => { if (event.key === 'Escape' && query !== '') { event.stopPropagation(); setQuery('') } },
        }),
        h('div', { className: 'st-flybody', role: 'tree', 'aria-label': title }, body),
      )
    }

    function SidebarBrowser({ wide, expandSidebar }) {
      const workspaces = useStore(host.workspaces.list)
      const sessions = useStore(host.sessions.list)
      const links = useSyncExternalStore(linkStore.subscribe, linkStore.get)
      const now = useNow(60000)
      const statuses = useStore(host.status || EMPTY_STATUS)
      const [menu, setMenu] = useState(null)
      // The hover flyout: { id, x, y, sticky } of the workspace currently shown, or null.
      const [fly, setFly] = useState(null)
      const hoverT = useRef(null)
      const closeT = useRef(null)
      useEffect(() => () => {
        if (hoverT.current !== null) clearTimeout(hoverT.current)
        if (closeT.current !== null) clearTimeout(closeT.current)
      }, [])
      const [notice, setNotice] = useState(null)
      const [stopArchive, setStopArchive] = useState(null)
      const closeMenu = useCallback(() => setMenu(null), [])
      const fail = useCallback((error) => { setNotice(t('error.action', { message: String((error && error.message) || error) })) }, [])
      useEffect(() => {
        if (notice === null) return undefined
        const id = setTimeout(() => setNotice(null), 7000)
        return () => clearTimeout(id)
      }, [notice])

      const doneSet = useSyncExternalStore(doneStore.subscribe, doneStore.get)
      useEffect(() => { doneStore.sync(sessions) }, [sessions])
      const tree = useMemo(
        () => buildTree({ workspaces, sessions, archived: workspaces.archivedSessionIds, pinned: workspaces.pinnedSessionIds, links, done: [...doneSet], waiting: waitingOf(statuses) }),
        [workspaces, sessions, links, doneSet, statuses],
      )

      const archive = useCallback(async (node) => {
        try {
          await host.workspaces.archiveSession(node.id)
        } catch (error) {
          const code = error && error.rpcError && error.rpcError.code
          if (code === 'workspace/session-active') setStopArchive(node)
          else fail(error)
        }
      }, [fail])

      const newHere = useCallback((workspaceId) => {
        try { Promise.resolve(host.openWorkspace(workspaceId)).catch(fail) } catch (error) { fail(error) }
      }, [fail])

      const rowCtx = useMemo(() => ({
        compact: true,
        // The flyout shows the whole nesting at once — nothing to collapse inside it.
        allOpen: true,
        open: (node) => host.open(node.id),
        remove: (node) => controller.request(node.id, node.title),
        pin: (node) => { (node.pinned ? host.workspaces.unpinSession(node.id) : host.workspaces.pinSession(node.id)).catch(fail) },
        time: (node) => agoLabel(node.activeAt ?? node.updatedAt, now),
      }), [now, fail])

      const openRowMenu = useCallback(({ node, x, y }) => {
        const items = [
          { label: t('menu.open'), run: () => host.open(node.id) },
          { label: t('menu.rename'), run: () => renamer.open(node.id, node.title) },
        ]
        // Standard menu parity: fork, pin and copy id join the tree's own actions; the shipped
        // menu offers fork and pin only for a live session, and this matches it.
        if (node.top && !node.archived) items.push({ label: t('menu.fork'), run: () => forkSession(node.id).catch((error) => setNotice(forkMessage(error))) })
        // Row actions apply to a real workspace session — a linked sub-session child included.
        if (node.top) {
          if (!node.archived) {
            items.push({
              label: node.pinned ? t('menu.unpin') : t('menu.pin'),
              run: () => { (node.pinned ? host.workspaces.unpinSession(node.id) : host.workspaces.pinSession(node.id)).catch(fail) },
            })
          }
          items.push({
            label: node.archived ? t('menu.unarchive') : t('menu.archive'),
            run: () => { if (node.archived) host.workspaces.unarchiveSession(node.id).catch(fail); else archive(node) },
          })
          if (!node.archived) {
            items.push({ label: t('menu.subsession'), run: () => createSubSession(node.id).catch((error) => setNotice(subSessionMessage(error))) })
            items.push({ label: t('menu.subsessionSummary'), run: () => createKnowledgeSubSession(node.id, node.title, workspaceIdFor(workspaces, node.id)).catch((error) => setNotice(subSessionMessage(error))) })
            items.push({ label: t('menu.moveUnder'), run: () => mover.open(node.id, node.title, moveCandidates(node.id, sessions, links, workspaces.archivedSessionIds)) })
          }
          if (links[node.id] !== undefined) {
            items.push({ label: t('menu.detach'), run: () => linkStore.move(null, node.id).catch(fail) })
          }
        }
        items.push({ label: t('menu.copyId'), run: () => copyText(node.id) })
        if (node.top) items.push({ label: t('menu.delete'), danger: true, run: () => controller.request(node.id, node.title) })
        setMenu({ id: node.id, x, y, items })
      }, [archive, fail, sessions, links, workspaces])

      // The hover flyout: opens beside the workspace row after a breath, stays while the pointer
      // travels into it, pins open on click, and keeps its place while a row menu is up.
      const openFly = useCallback((id, anchor, sticky) => {
        const box = anchor.getBoundingClientRect()
        const vw = window.innerWidth || 1280
        const vh = window.innerHeight || 800
        const x = box.right + 6 + 316 > vw ? Math.max(8, box.left - 320) : box.right + 6
        const y = Math.max(8, Math.min(box.top - 6, vh - 480))
        setFly({ id, x, y, sticky })
      }, [])
      const closeFly = useCallback(() => setFly(null), [])
      const hoverIn = useCallback((id, anchor) => {
        if (closeT.current !== null) { clearTimeout(closeT.current); closeT.current = null }
        if (hoverT.current !== null) clearTimeout(hoverT.current)
        hoverT.current = setTimeout(() => { hoverT.current = null; openFly(id, anchor, false) }, 120)
      }, [openFly])
      const hoverOut = useCallback(() => {
        if (menu !== null) return // the row menu opens from the flyout — do not drop it
        if (closeT.current !== null) clearTimeout(closeT.current)
        closeT.current = setTimeout(() => { closeT.current = null; setFly((f) => (f && f.sticky ? f : null)) }, 250)
      }, [menu])

      if (!wide) {
        return h(
          'div',
          { className: 'st-rail' },
          h('button', { type: 'button', className: 'st-hbtn', title: t('panel'), 'aria-label': t('panel'), onClick: () => { if (expandSidebar) expandSidebar() } }, PanelIcon({ size: 18 })),
        )
      }

      const loading = workspaces.phase !== 'ready' || sessions.phase !== 'ready'
      let content
      if (loading && tree.length === 0) content = h('div', { className: 'st-note', role: 'status' }, t('state.loading'))
      else if (tree.length === 0) {
        // A brand-new DSH: the tree adds its own first workspace, folder path in — classic stays as the alternative.
        content = h(
          'div',
          { className: 'st-note' },
          h('div', null, t('state.noWorkspaces')),
          h('button', { type: 'button', className: 'st-btn', style: { marginTop: 8 }, onClick: () => workspacer.openAdd() }, t('side.addWorkspace')),
          h('button', { type: 'button', className: 'st-btn', style: { marginTop: 8, marginLeft: 8 }, onClick: () => setSidebarMode('classic') }, t('state.openClassic')),
        )
      } else {
        // The sidebar lists workspaces — plus the starred ones, pinned to the sidebar itself,
        // plus whatever asks to be seen RIGHT NOW (working, finished unseen, or the session open
        // in the main view), flattened out of the trees and tagged with its workspace. The rest
        // of each workspace lives in the flyout.
        const pinned = buildPinned(tree)
        const starred = new Set(pinned.map((node) => node.id))
        const active = buildActive(tree).filter((node) => !starred.has(node.id))
        const flatRow = (node) => h(NowRow, { key: node.id, node, ctx: rowCtx, menuId: menu && menu.id, onMenu: openRowMenu })
        content = [
          pinned.length > 0 ? h('div', { key: 'pin', className: 'st-note', style: { marginTop: 4, paddingLeft: 8 } }, t('pinned.heading')) : null,
          ...pinned.map(flatRow),
          active.length > 0 ? h('div', { key: 'now', className: 'st-note', style: { marginTop: 4, paddingLeft: 8 } }, t('now.heading')) : null,
          ...active.map(flatRow),
          ...tree.map((ws) => h(
          'div',
          { key: ws.id, className: 'st-ws', role: 'none' },
          h(
            'button',
            {
              type: 'button',
              className: 'st-wshead',
              'aria-expanded': fly !== null && fly.id === ws.id ? 'true' : 'false',
              title: ws.path,
              onClick: (event) => {
                if (fly !== null && fly.id === ws.id && fly.sticky) closeFly()
                else openFly(ws.id, event.currentTarget, true)
              },
              onPointerEnter: (event) => hoverIn(ws.id, event.currentTarget),
              onPointerLeave: () => hoverOut(),
              onContextMenu: (event) => {
                event.preventDefault()
                setMenu({
                  id: `ws:${ws.id}`,
                  x: event.clientX,
                  y: event.clientY,
                  items: [
                    { label: t('menu.newSession'), run: () => newHere(ws.id) },
                    { label: t('menu.ws.rename'), run: () => workspacer.openRename(ws.id, ws.title) },
                    { label: t('menu.ws.remove'), danger: true, run: () => workspacer.openDelete(ws.id, ws.title) },
                    { label: t('menu.copyPath'), run: () => copyText(ws.path) },
                  ],
                })
              },
            },
            // Work in progress (spinner) and finished answers (green dot) ride on the folder's left;
            // a request waiting on you inside gets the big "!" marker right of the name instead.
            ws.running
              ? h('span', { className: 'st-spin', role: 'img', 'aria-label': t('row.running'), title: t('row.running') })
              : ws.doneCount > 0
                ? h('span', { className: 'st-dot st-dot-done', role: 'img', 'aria-label': t('row.done'), title: t('row.done') })
                : null,
            h('span', { className: 'st-wsname' }, ws.title),
            ws.waitingCount > 0 ? waitBadge(t('row.waiting')) : null,
            h(
              'span',
              { className: 'st-wsplus', role: 'button', title: t('side.newHere'), 'aria-label': t('side.newHere'), onClick: (event) => { event.stopPropagation(); newHere(ws.id) } },
              PlusIcon(),
            ),
            h('span', { className: 'st-count' }, ws.total),
          ),
        )),
        ]
      }

      const flyWs = fly === null ? null : tree.find((w) => w.id === fly.id) || null

      return h(
        'div',
        { className: 'st-side', onKeyDown: (event) => { if (event.key === 'Escape' && fly !== null) closeFly() } },
        h(
          'div',
          { className: 'st-sidehead' },
          h('span', { className: 'st-sidetitle' }, t('side.title')),
          h('button', { type: 'button', className: 'st-hbtn', title: t('side.addWorkspace'), 'aria-label': t('side.addWorkspace'), onClick: () => workspacer.openAdd() }, PlusIcon()),
          h('button', { type: 'button', className: 'st-hbtn', title: t('side.classic'), 'aria-label': t('side.classic'), onClick: () => setSidebarMode('classic') }, ListIcon()),
        ),
        notice !== null ? h('div', { className: 'st-notice', role: 'alert' }, notice) : null,
        h('div', { role: 'tree', 'aria-label': t('side.title') }, content),
        flyWs !== null
          ? h(WorkspaceFlyout, {
            key: flyWs.id,
            wsId: flyWs.id,
            title: flyWs.title,
            x: fly.x,
            y: fly.y,
            menuId: menu && menu.id,
            ctx: rowCtx,
            onMenu: openRowMenu,
            onNew: () => { closeFly(); newHere(flyWs.id) },
            onClose: closeFly,
            onEnter: () => { if (closeT.current !== null) { clearTimeout(closeT.current); closeT.current = null } },
            onLeave: hoverOut,
          })
          : null,
        menu ? h(ContextMenu, { menu, onClose: closeMenu }) : null,
        stopArchive !== null
          ? h(StopArchiveDialog, {
            node: stopArchive,
            onClose: () => setStopArchive(null),
            onConfirm: (id) => { host.workspaces.archiveSession(id, { stopActivity: true }).catch(fail) },
          })
          : null,
      )
    }

    function SidebarRoot(props) {
      return h(SidebarBoundary, null, h(SidebarBrowser, props))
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

    // ───────────────────────────── registration ─────────────────────────────
    return {
      // uiSession is the client's own per-session UI status service (pendingInteraction etc.) —
      // reading a Context property that is not in this list THROWS (cordis reflect.ts), so it
      // must be declared here, not just guarded at the read.
      inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'uiSession'],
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
        host.workspaces = ctx.workspaces
        host.sessions = ctx.sessions
        // The client's own per-session UI status store ({ running, pendingInteraction, … } per id) —
        // the same source the stock sidebar uses for its approval/question badges. The read is
        // wrapped because a context property that cannot be served THROWS here (v0.11.0 crashed
        // the whole sidebar exactly this way); absent → null, and rows simply never glow amber.
        try {
          host.status = (ctx.uiSession && ctx.uiSession.sessionStatus) || null
        } catch {
          host.status = null
        }
        host.open = open
        host.openWorkspace = (workspaceId) => ctx.uiWorkspace.openWorkspace(workspaceId)

        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, () => h(TreePage, { ctx: page })))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 15, locale: NS, label: () => t('panel') },
          PanelIcon,
        ))
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register(
          { name: 'sidebar.workspaces.session.menu.item', id: 'session-tree.delete', order: 900 },
          DeleteMenuItem,
        ))
        // The classic list keeps everything the tree could do: the plugin's own session actions
        // ride along in the shipped session menu, just above the delete entry.
        const shippedItems = [
          ['session-tree.subsession', 850, SubSessionMenuItem],
          ['session-tree.subsession-summary', 860, SubSessionSummaryMenuItem],
          ['session-tree.move-under', 870, MoveUnderMenuItem],
          ['session-tree.detach', 880, DetachMenuItem],
          ['session-tree.show-tree', 890, ToTreeMenuItem],
        ]
        for (const [id, order, Item] of shippedItems) {
          ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register(
            { name: 'sidebar.workspaces.session.menu.item', id, order },
            Item,
          ))
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.delete-dialog', locale: NS },
          DeleteDialog,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.rename-dialog', locale: NS },
          RenameDialog,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.move-dialog', locale: NS },
          MoveDialog,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.workspace-dialog', locale: NS },
          WorkspaceDialog,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-tree.toast', locale: NS },
          FlashToast,
        ))
        // Read the recorded sub-session links once the host is reachable; the tree already drew the
        // host parent links, and these fill in the plugin's own nesting from here.
        ctx.effect(() => { void linkStore.reload() }, 'session-tree: load links')

        // The tree takes the place of the sidebar's Workspaces list. Registering at a lower priority number than
        // the shipped browser (which sits at 0) makes ours the one that renders; disposing it brings the shipped
        // list back, which is what the "Classic list" button does. The choice is remembered.
        let sidebarRegistration = null
        const mountSidebar = () => {
          if (sidebarRegistration === null) {
            sidebarRegistration = ctx.slots.register({ name: 'sidebar.workspaces', priority: -1, locale: NS }, SidebarRoot)
          }
        }
        const unmountSidebar = () => {
          if (sidebarRegistration !== null) {
            const dispose = sidebarRegistration
            sidebarRegistration = null
            dispose()
          }
        }
        setSidebarMode = (mode) => {
          modeStore.set(mode)
          if (mode === 'tree') mountSidebar()
          else unmountSidebar()
        }
        ctx.slots.inject('sidebar.workspaces', () => {
          if (modeStore.get() === 'tree') mountSidebar()
          return unmountSidebar
        })
      },
      /** Test hook: the pure pieces — tree builder, move candidates, briefing text, workspace lookup, done tracking — and the string tables. */
      __test: { buildTree, buildActive, buildPinned, moveCandidates, buildBriefing, workspaceIdFor, doneStore, forkMessage, linkStore, flashStore, workspacer, modeStore, shippedMenuItems: { SubSessionMenuItem, SubSessionSummaryMenuItem, MoveUnderMenuItem, DetachMenuItem, ToTreeMenuItem, FlashToast }, WorkspaceDialog, WorkspaceFlyout, dictionaries: { en, de, zh }, SidebarBrowser, host },
    }
  },
})
