# Session Tree — workspaces, sessions and sub-sessions, with permanent delete

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) bundle that changes two things in the
sidebar:

1. **The Workspaces list becomes a tree.** Every workspace, with its sessions, and every session with its
   sub-sessions (sub-agents), collapsible and filterable — right where the flat list used to be.
2. **A real delete.** *Delete permanently…* in the session right-click menu. The shipped menu
   can only *archive*.

<img src="docs/shot-0-sidebar.png" alt="The sidebar's Workspaces list as a tree" width="290">

> The screenshots show the real UI with sample session titles and paths swapped in before capture.

## What you get

### The sidebar tree

On install the sidebar's **Workspaces** section is replaced by the tree. The header has a filter button and a
**Classic list** button: one click brings the original list back (for renaming a workspace, adding one, renaming or
forking a session …), and the choice is remembered. A **Session tree** entry in the panel list shows the same tree
full-width, with a button to put it back in the sidebar.

> Why a replacement and not an addition? The shipped list cannot show rows *inside* rows — there is no extension
> point for that — so nesting sub-sessions means taking over the section (`sidebar.workspaces`). The Classic switch is
> the way out, and if the tree ever fails to render it shows the reason and offers that switch instead of a broken sidebar.
> (The shipped *View options → Group by → Workspace Tree* is a different layout of the same sessions; checked on a live
> install, it does not nest sub-sessions under their parent.)

- Workspace → sessions → sub-sessions, nested to any depth. The first 7 sessions of a workspace are shown, then
  *Show N more sessions*, like the shipped list.
- A count badge on every session that has sub-sessions, the time since it was last updated, ★ for pinned, and a
  highlight on the session open in the main view. A session that is working shows a small spinner (a collapsed parent
  shows it while anything inside it is working); when the answer is done it turns back into the plain dot.
- Right-click a session: **Open · Pin / Unpin · Archive / Unarchive · Copy session ID · Delete permanently…**
  (a sub-session only offers Open and Copy ID). Right-click a workspace: **New session here · Copy folder path**; the
  **+** on a workspace row does the same. Archiving a running session asks before it stops the work.
- Not in the tree (use *Classic list*): renaming or removing a workspace, adding a workspace, renaming or forking a session.
- Collapsed to the narrow rail, the sidebar shows a single icon that expands it again.
- Archived sessions sit in a collapsed **Archived (n)** group per workspace, so you can delete those too.
- A filter box. A match keeps the session's whole branch; a match deep in a branch keeps just the path to it.
- Click a session or sub-session to open it. Keyboard: `Enter` open, `Delete` delete, `←` / `→` collapse / expand,
  `Menu` / `Shift+F10` context menu.
- Expanded / collapsed state is remembered in the browser.
- **Nothing is hard-coded.** The tree is built live from the workspace and session lists the app already has,
  so a workspace you add tomorrow shows up on its own.

![The same tree as a full-width page](docs/shot-1-tree.png)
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

**One limitation you should know about.** DSH keeps a session that was *created or opened during the current run* in
memory and has no way to forget it, so its row would reappear (as an "Ungrouped" entry) even though its files are gone.
The plugin therefore **hides** such a leftover by archiving it, and the dialog says so. After DSH restarts the leftover is
gone and a startup sweep removes the archive entry. Sessions from earlier runs vanish completely.

Turning the plugin off brings back the original sidebar list and removes the menu entry. It never changes or deletes anything by itself.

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

**It is standalone.** The package has no dependencies of any kind — nothing to `npm install`, no lockfile, no build step,
no external service, no network access, and nothing specific to the machine it was written on. The host half uses only
Node built-ins; the browser half uses only the `react` and `react-dom` DSH already provides. A test enforces all of that
(`test/package.test.js`), and the packed tarball was run from an empty folder with no `node_modules` above it.

**On a brand-new DSH.** Install and refresh; that is all. With no workspace yet the sidebar says so and offers a button to
the Classic list, where the first workspace is added; from then on it fills itself. Nothing is created on disk at install
time, and no setting needs changing.

**On a DSH that is already running, with sessions.** Install it from *Plugins* without restarting DSH (the host part
hot-loads), then refresh the page once. Your existing workspaces, sessions and sub-sessions appear in the tree
straight away. Nothing is migrated, rewritten or touched at install. The one thing that changes is what you see: the
sidebar's Workspaces list is now the tree, and the **Classic list** button in its header puts the original back whenever you
like. Sessions that are open or running keep running; deleting is the only action that removes anything, and only after
a confirmation.

To check a DSH before installing, `node scripts/doctor.js [dsh-home]` is read-only and reports whether the on-disk
layout is the one this plugin knows (sessions folder, session cache, workspace registry). It exits non-zero only if the
layout looks different; a fresh DSH with nothing in it passes.

Revert: click **Classic list** in the sidebar header for the original list, or remove `@local/session-tree` in the plugin
manager to drop the plugin entirely. Sessions are untouched either way.

## Requirements and limits

- A DSH build with the workspace sidebar slots (`sidebar.workspaces` — which this bundle takes over —,
  `sidebar.panellist`, `main`, `sidebar.workspaces.session.menu.item`, `shell.overlay`). Developed against `0.2.2-rc.5`.
  If a future DSH changes `sidebar.workspaces`, switch to *Classic list*; everything else keeps working.
- The host half finds the DSH home from `$DSH_HOME` (fallback `~/.dsh`).
- Empty "blank" sessions (what *New Session* shows before you write anything) do have a folder on disk. The tree
  hides them; the normal sidebar hides them too unless selected.
- Opening a workspace (which this plugin does when you delete the session you are looking at) makes the app create an
  empty blank session in that workspace if it has none. That is the app's normal behaviour, not something the plugin
  adds, and the blank is reused by the next *New Session*.
- The sidebar tree does not re-implement the shipped list's search across message contents, add-workspace, rename
  or fork. They stay one click away under *Classic list*. (The shipped menus for those open dialogs that live inside the
  region the tree replaces, which is why the tree has its own menu and does not borrow the shipped one.)
- Sub-sessions cannot be deleted one by one: the parent keeps listing them, so delete the parent to remove its tree.
- English, German and Chinese strings.

## Verification

Run on 2026-12-15 against DSH `0.2.2-rc.5` in a real browser session (Playwright); nothing here is simulated except
where noted.

| Check | Result |
|---|---|
| Unit tests (`npm test`) — file logic, HTTP rules, ghost hiding and startup sweep, tree building, string tables (same keys and `{placeholders}` in en / de / zh, no missing or dead key), no BOM or double-encoded text, standalone package rules, host entry as DSH loads it (incl. an empty home), headless sidebar rendering (empty DSH, loading, first session, sub-sessions, spinner, rail) | 66 / 66 pass |
| The packed tarball, extracted into an empty folder with no `node_modules` above it: modules import, `doctor` passes on an empty and on a missing DSH home, plan / delete / sweep behave on an empty home, the first session can be deleted once it exists | yes |
| Spinner while a session works, plain dot when it is done (watched live: spinner for ~5 s, then the dot) | yes |
| **Sidebar tree** replaces the shipped list (all 3 workspaces, counts, nesting, time labels, 0 console errors) | yes |
| Sidebar menus: session (Open, Pin, Archive, Copy ID, Delete), sub-session (Open, Copy ID), workspace (New session here, Copy path); menu stays open until you act | yes |
| Pin / Unpin and Archive / Unarchive from the sidebar tree (★ and the *Archived* group follow; registry lists identical to before afterwards) | yes |
| Filter, *Show N more sessions* / *Show fewer*, click opens the session and highlights it, **+** on a workspace, Delete dialog from the sidebar menu (cancelled), collapsed rail icon expands again | yes |
| *Classic list* brings the shipped list back, survives a reload, and the page button returns to the tree | yes |
| A deleted session that the host still lists is hidden (archived), the dialog says so, no "Ungrouped" ghost appears | yes |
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
- A real install on a second, empty DSH. The empty-DSH behaviour is verified by tests, the packed tarball and a headless
  render of the sidebar, but this machine has only one DSH and starting another was not part of the job.
- The sidebar's error fallback (a render failure should show the reason and a *Classic list* button instead of a broken
  sidebar). It could not be provoked in the live app; the code path is a standard React error boundary.
- The startup sweep after a real DSH restart (unit-tested; a restart would have ended the session this was built in).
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
