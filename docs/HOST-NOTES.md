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

## Client-side data the tree uses

- `ctx.workspaces.list` → `{ items: [{ workspaceId, path, title, sessionIds }], archivedSessionIds, pinnedSessionIds, phase }`
- `ctx.sessions.list` → `{ ids, byId: { [id]: { displayTitle, running, blank, updatedAt, parentId?, origin?, retainedBy } }, phase }`;
  sub-sessions appear in `byId` with `parentId` and `origin: 'subagent'`.
- `ctx.uiWorkspace.openSession(id)` / `.openWorkspace(workspaceId)`.

## Slots used

| Slot | For |
|---|---|
| `sidebar.panellist` (id `session-tree`) + `main` (key `session-tree`) | the panel icon and its page |
| `sidebar.workspaces.session.menu.item` | *Delete permanently…* in the shipped session menu (right-click and "…") |
| `shell.overlay` | the confirmation dialog |
