# Host notes — how DSH stores sessions

What the delete logic relies on. Verified read-only against DSH `0.2.2-rc.5` on Windows; paths use `$DSH_HOME`
(default `~/.dsh`). If a future DSH changes any of this, `delete-core.js` and its tests are the only places to adjust.

## Where a session lives

| What | Location | Role |
|---|---|---|
| Workspace registry | `$DSH_HOME/storages/workspace.json` | per workspace: `path`, `title`, `sessionIds` (top-level sessions only); global: `workspaceIds` (order), `archivedSessionIds`, `pinnedSessionIds` |
| Session log | `$DSH_HOME/sessions/<workspace-key>/<folder>/session.v4.jsonl.zstd` | the event log, one folder per session |
| Session cache | `$DSH_HOME/storages/session_projcache/sessions/<session id>.json` | derived summary: `identity.cwd`, `rows.title`, `rows.subagentCatalog` |
| Workspace project directory | the workspace's `path` | **owned by the user, not by the session — never touched** |

`<workspace-key>` is the workspace path with `:` removed and `\` replaced by `-`, wrapped in `--`
(`D:\proj` → `--D-proj--`). The encoding is lossy, so the plugin never re-derives it: it looks a session up by
scanning every folder under `sessions/`. That is why workspaces added later need no change.

## Two kinds of session

- **Top-level**: folder `session-<uuid>`, listed in a workspace's `sessionIds`.
- **Sub-session** (sub-agent): folder is the bare `<uuid>`, *not* listed in any workspace.

**The cache file is named by the exact id**, so `session-<uuid>.json` for a top-level session but plain
`<uuid>.json` for a sub-session (53 of 53 on the machine this was measured on). An earlier version of the plugin
assumed `session-<uuid>.json` for both; the first live delete of a parent with a child left the child's cache behind,
which is how this was found. `test/delete-core.test.js` now builds its fixtures with the real naming and has a
decoy-file test for it.

## The parent → child link

Stored in the **parent's** cache file: `rows.subagentCatalog.val.head.values[]`, entries
`{ childId, childCreatedAt, mode, label, name }`. `childId` is the child's bare folder name. Nesting is recursive
(a child has its own catalog). Children belong to their parent's workspace.

## A second kind of link: plugin-owned sub-sessions

A sub-session created from the tree menu (*Add sub-session…*, `ctx.sessions.fork`) is an ordinary top-level session
as far as the host is concerned — folder `session-<uuid>`, listed in the workspace's `sessionIds`, and **no host
structure records its parent**. The plugin keeps those links itself in `$DSH_HOME/session-tree-links.json`:
`{ "version": 1, "links": { "<childId>": "<parentId>" } }`, written atomically (temp + rename). `links-core.js` owns
the file (load / add / prune / expandPlanned), refuses self-links, second parents and cycles, and `api.js` merges
the links into every delete plan and prunes them on a successful delete — so the cascade above covers them too. An
unparseable file starts the plugin with an empty link set and a warning; tree and delete keep working.

## Registry behaviour that shapes the delete

- The folders are the source of truth for *which sessions exist*; the registry is an ordered index over them.
- `sessionPersistence` has `create / open / flush / stat / list` and **no delete**, hence the plugin's own `fs.rm`.
- Index updates go through the registry (`entity.detachSession`, `unpinSession`, `unarchiveSession`). Editing
  `workspace.json` directly is wrong: the host holds it in memory and would overwrite the edit.
- Startup validates registry order, workspace paths and double accounting — **not** archived / pinned ids, so a stale
  id there cannot stop the host booting. A stale id in a workspace's `sessionIds` is filtered out with a warning.
- Archiving with `stopActivity` writes the durable gate that every wake-up reads, then stops work. The delete's
  *Stop and delete* path uses exactly that, so stopped work cannot restart before the files are gone.
- `ctx.waterfall('workspace/session-activity', { sessionId })` answers "is anything running here?" — the same
  question the shipped *Archive* action asks.

## Why a deleted session can still show up (and what the plugin does about it)

`ApiSessionList.list()` builds the sidebar list from `sessionQuery.listSessions()` = the persistence `list()`, which is
the session files on disk **plus a `pending` set of sessions created in this process**, and attached live sessions are
summarised from memory. Neither the persistence layer nor the session store has a way to forget a session (the store's
detach disposer belongs to the agent fiber that created it). So a session created or opened during the current run keeps
being listed after its files are removed — as an "Ungrouped" row, because it no longer belongs to any workspace.
Sessions from earlier runs are read from disk and disappear as soon as their files do.

The sidebar hides archived sessions, so after removing the files the plugin asks `registry.sessionKnown(id)`; if the host
still knows the session it archives it (with `stopActivity`) instead of un-archiving it, and reports it as `hidden`. A
sweep ~20 s after startup removes archived / pinned entries whose session exists neither on disk nor in the host.
(`sessionKnown` reads the registry's cached header index, so the plugin refreshes that index first.)

## Client-side data the tree uses

- `ctx.workspaces.list` → `{ items: [{ workspaceId, path, title, sessionIds }], archivedSessionIds, pinnedSessionIds, phase }`
- `ctx.sessions.list` → `{ ids, byId: { [id]: { displayTitle, running, blank, updatedAt, parentId?, origin?, retainedBy } }, phase }`;
  sub-sessions appear in `byId` with `parentId` and `origin: 'subagent'`.
- `ctx.uiWorkspace.openSession(id)` / `.openWorkspace(workspaceId)`.
- `ctx.sessions.rename(id, title)` (or via a bound reference: `ctx.sessions.using(id, opts, ref => ref.binding.session.rename(title))`)
  and `ctx.sessions.fork({ sessionId, increaseTitle: true })` → new session id — these back *Rename…* and *Add sub-session…*;
  the host has no delete, only these plus pin/archive.

## Slots used

| Slot | For |
|---|---|
| `sidebar.workspaces` (single; registered with `priority: -1`, the shipped browser sits at 0) | the sidebar tree. Disposing the registration brings the shipped list back — that is the *Classic list* switch. It shadows the shipped UI (`replaceRisk: shadows-shipped-ui`): the shipped Rename / archive-confirm / workspace dialogs live inside this region, so the tree uses its own menu and never borrows the shipped one. |
| `sidebar.panellist` (id `session-tree`) + `main` (key `session-tree`) | the panel icon and its full-width page |
| `sidebar.workspaces.session.menu.item` | *Delete permanently…* in the shipped session menu (right-click and "…") |
| `shell.overlay` | the confirmation dialog |
