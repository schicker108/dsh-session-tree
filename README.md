# Session Tree — workspaces, sessions and sub-sessions, with permanent delete

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) bundle that adds two things the
sidebar is missing:

1. **A tree.** Every workspace, with its sessions, and every session with its sub-sessions
   (sub-agents), as one collapsible, filterable view.
2. **A real delete.** *Delete permanently…* in the session right-click menu. The shipped menu
   can only *archive*.

![Workspaces, sessions and sub-sessions as a tree](docs/shot-1-tree.png)

> The screenshots show the real UI with sample session titles and paths swapped in before capture.

## What you get

### The tree

A new **Session tree** entry in the sidebar's panel list (next to *Plugins* and *Automation tasks*).

- Workspace → sessions → sub-sessions, nested to any depth.
- A count badge on every session that has sub-sessions, a green dot while one is running, ★ for pinned.
- Archived sessions sit in a collapsed **Archived (n)** group per workspace, so you can delete those too.
- A filter box. A match keeps the session's whole branch; a match deep in a branch keeps just the path to it.
- Click a session or sub-session to open it. Keyboard: `Enter` open, `Delete` delete, `←` / `→` collapse / expand,
  `Menu` / `Shift+F10` context menu.
- Expanded / collapsed state is remembered in the browser.
- **Nothing is hard-coded.** The tree is built live from the workspace and session lists the app already has,
  so a workspace you add tomorrow shows up on its own.

![Right-click menu on a session in the tree](docs/shot-2-tree-menu.png)

### Delete permanently

Right-click any session — in the tree **or in the normal sidebar list** — and choose
**Delete permanently…** (red, just above *Archive session*). The "…" button and the trash icon on a tree row do the same.

<img src="docs/shot-4-sidebar-menu.png" alt="Delete permanently in the shipped session menu" width="230">

A confirmation dialog first asks the host what *would* be removed, and lists it:

<img src="docs/shot-3-confirm.png" alt="Confirmation dialog listing the sub-sessions that go with the session" width="480">

| | |
|---|---|
| **Removed** | the session, **all of its sub-sessions** (recursively), their stored logs and cached summaries, and their entries in the workspace list, pinned list and archive list |
| **Never touched** | **files the sessions created in your workspace** (code, manifests, documents …) and every other session |
| **Undo** | none. It is permanent. |
| **Running work** | refused by default. If something is running the dialog says so and the button becomes **Stop and delete**; work is stopped first, and if it cannot be stopped nothing is deleted. |
| **Open in the main view** | the view moves off the deleted session, so you cannot keep typing into one that no longer exists |

Turning the plugin off removes the panel and the menu entry. It never changes or deletes anything by itself.

## How it works

```
 browser (client.js)                         DSH host (index.js → api.js → delete-core.js)
 ───────────────────                         ───────────────────────────────────────────────
 tree  ←─ workspace + session lists the app already has (no extra requests)
 dialog ── GET  /session-tree/plan ───────→  subtree from the session cache, activity per session
 confirm ─ POST /session-tree/delete ─────→  1. refuse if anything runs (or stop it first)
                                             2. remove folders + caches, leaves first
                                             3. update the workspace registry via its own methods
                                             4. refresh the registry's header index
```

- **Why a host half at all?** A browser cannot delete files, and DSH's session store has no delete operation —
  only archive. The host half removes `~/.dsh/sessions/<workspace>/<session>/` and the matching
  `session_projcache` file, then tells the workspace registry (`detachSession`, `unpinSession`,
  `unarchiveSession`). It never edits `workspace.json` by hand.
- **Which sessions are children?** A parent's cache lists them under `rows.subagentCatalog`. The walk is
  recursive, cycle-safe and capped.
- **Leaves first.** Children are removed before their parent, so the parent's list of children survives until the
  end. If something fails halfway the parent is kept and *the same action can simply be repeated*.
- **Safe to call?** Both routes sit behind the app's own connection check. The delete route additionally needs a
  custom intent header (so a web page on another origin cannot trigger it — browsers would require a pre-flight
  this server never answers), a JSON body, a same-origin `Origin`, and a strictly validated id
  (`session-<uuid>` or `<uuid>` only — no path can get through). Overlapping deletes are serialised. All paths are
  checked to lie inside the sessions and cache folders before anything is removed.

## Install

DeepSeek Harness → **Plugins → Add plugin**, source:

```
git+https://github.com/schicker108/dsh-session-tree.git
```

or from a checkout: `plugin_manager` → `install_bundle` with `link:<path-to-checkout>` (how this machine runs it).
Client-side change: hard-refresh the GUI (`Ctrl+Shift+R`) after installing or updating.

Revert: remove `@local/session-tree` in the plugin manager. The panel and menu entry disappear; sessions are untouched.

## Requirements and limits

- A DSH build with the workspace sidebar slots (`sidebar.panellist`, `main`,
  `sidebar.workspaces.session.menu.item`, `shell.overlay`). Developed against `0.2.2-rc.5`.
- The host half finds the DSH home from `$DSH_HOME` (fallback `~/.dsh`).
- Empty "blank" sessions (what *New Session* shows before you write anything) do have a folder on disk. The tree
  hides them; the normal sidebar hides them too unless selected.
- Opening a workspace (which this plugin does when you delete the session you are looking at) makes the app create an
  empty blank session in that workspace if it has none. That is the app's normal behaviour, not something the plugin
  adds, and the blank is reused by the next *New Session*.
- The tree page is not a replacement for the shipped list: search, add-workspace and rename stay where they are.
- English, German and Chinese strings.

## Verification

Run on 2026-12-15 against DSH `0.2.2-rc.5` in a real browser session (Playwright); nothing here is simulated except
where noted.

| Check | Result |
|---|---|
| Unit tests (`npm test`) — file logic, HTTP rules, tree building, string tables (same keys and `{placeholders}` in en / de / zh, no missing or dead key) | 37 / 37 pass |
| Routes: wrong method / missing intent header / wrong content type / bad id | 405 / 403 / 415 / 400, nothing deleted |
| Tree shows all workspaces, counts match the registry, archived groups, running dot | yes |
| Right-click menu in the tree and in the shipped list; entry geometry matches its neighbours (34 px, same label offset) | yes |
| Cancel in the dialog | nothing removed (checked on disk) |
| **Real delete** of two throw-away sessions, in two different workspaces | folder, cache and index entry gone; other sessions and project folders untouched; the shipped list drops the row with no reload; nothing re-appears |
| **Real delete of a parent with a sub-session**, run twice: once while both were still running (dialog offered **Stop and delete**), once after both had finished | "Deleted 2 session(s)"; both folders, both caches (the child's cache is named `<uuid>.json`, not `session-<uuid>.json`), index entry and archive/pin entries gone; before/after file lists match exactly except for the app's own blank session |
| Deleting the session open in the main view | view leaves it |
| Click to open a session and a sub-session from the tree | opens |
| Keyboard: `→` / `←` expand / collapse, `Enter` open, `Menu` and `Shift+F10` context menu, `Esc` closes it, `Delete` opens the dialog (cancelled, nothing removed) | works |
| Expanded sessions and collapsed workspaces survive a page reload | yes |
| Dark theme; 390 px wide (no horizontal overflow, long titles truncate) | ok |
| Plugin detail page (description, preview image, 1 running component) | ok |

**Not verified live:**

- Grandchildren (a sub-session that has sub-sessions of its own) on a live system: none exist on this machine. They
  are covered by unit tests, and the plan code is the same recursion that handled the child level live.
- The case where *Stop and delete* cannot stop the work (unit-tested with fakes only).
- The German and Chinese strings on screen. They are checked by test (same keys and placeholders as English, no empty
  or unused string), but switching the app's language only to look at them would have changed your setting.
- Safari, touch devices.

![Dark theme](docs/shot-6-dark.png)

<img src="docs/shot-5-narrow.png" alt="Narrow layout, 390 px" width="390">

## Development

```
npm test        # node test/delete-core.test.js && node test/api.test.js && node test/tree-model.test.js
```

- `delete-core.js` — file-system logic, no DSH imports, tested against a fixture directory
- `api.js` — routes and registry cleanup with every host dependency injected
- `index.js` — thin wiring into the DSH web server
- `client.js` — the tree, the dialog and the menu entry; one self-contained file (bundles load as one module)

Note: `node --test <dir>` fails with `spawn EPERM` inside the DSH sandbox; run the test files directly as `npm test` does.

## License

MIT
