# Session Tree — workspaces, sessions and sub-sessions, with rename and permanent delete

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) bundle that changes three things in the
sidebar:

1. **The sidebar becomes your workspaces.** Each row is a workspace — with a spinner while something inside is
   working and a green dot when an answer finished unseen. And you are never lost: anything **happening now** —
   a session working, an answer finished while nobody watched, or simply the session open in the main view —
   sits at the top of the sidebar itself, tagged with its workspace, one click away. Hover (or click to pin
   open) a workspace and a panel appears beside it: its sessions and sub-sessions, the whole nesting
   click-through, searchable and scrollable, with working and freshly-finished sessions at the top.
2. **Rename and sub-sessions in the menu.** The shipped rename dialog lived inside the list the tree replaces,
   so the tree brings it back; *Add sub-session…* forks a session (the child starts with the parent's full
   context) and nests it under the parent — *Add sub-session with a summary…* instead starts an **empty** session
   that knows the parent's outline, and *Move under…* nests any existing session under another.
3. **A real delete.** *Delete permanently…* in the session right-click menu. The shipped menu
   can only *archive*.

<img src="docs/shot-0-sidebar.png" alt="The Workspaces tree" width="290">

> The screenshots show the real UI with sample session titles and paths swapped in before capture.

## What you get

### The sidebar tree

On install the sidebar's **Workspaces** section is replaced. Its rows are the workspaces, each with the status of
what runs inside; hovering a row opens its sessions in a flyout panel — searchable, scrollable, the full nesting
open. The header keeps an **Add workspace…** button and a **Classic list** button: one click brings the original
list back, and the choice is remembered. A **Session tree** entry in the panel list shows the same tree full-width
as a page, with a button to put it back in the sidebar.

> Why a replacement and not an addition? The shipped list cannot show rows *inside* rows — there is no extension
> point for that — so nesting sub-sessions means taking over the section (`sidebar.workspaces`). The Classic switch is
> the way out, and if the tree ever fails to render it shows the reason and offers that switch instead of a broken sidebar.
> (The shipped *View options → Group by → Workspace Tree* is a different layout of the same sessions; checked on a live
> install, it does not nest sub-sessions under their parent.)

- **Pinned sessions** — hover any session row and a **star** appears (rows, flyout, page, and the flat lists;
  the menu entry does the same). Starred sessions get their own block at the top of the sidebar, from every
  workspace at once, tagged and clickable — important things stay one click away for good. It is the host's own
  pin: the classic list floats them too, and unpinning (star again) removes the row.
- **Needs you — a blinking “!”. ** When a session waits on *you* (an approval to decide, a question the agent
  asked, a plan to okay), its row stops quietly spinning and a **big amber “!” badge pops out of the chat-window
  side, stabs at the session name with its left-pointing arrowhead and slides back — on a loop**, with a tooltip
  naming what blocks.
  The flat sidebar rows, the flyouts, the page tree — and the workspace rows themselves, so even a closed folder
  glows when something inside is stuck on you. This is the client's own live session-status source (the same one
  the stock UI reads: approval / question / plan-review), wired in once and self-clearing the moment you answer.
- **Happening now** follows right under the pins whenever anything asks to be seen: sessions working, answers finished unseen,
  and the session open in the main view — from every workspace at once, tagged with where they live. They leave
  the list on their own when the work is watched, done or opened.
- Hover opens a workspace's panel; a click pins it open, another click, `Esc` or opening a session closes it. Inside:
  workspace → sessions → sub-sessions, nested to any depth, all open and clickable, all of them — no show-more.
  A search field filters by title (a match keeps the session's whole branch; a match deep in a branch keeps just the
  path to it), and the panel scrolls when the folder is full.
- The panel opens with **whatever needs attention on top**: sessions with work running, then answers that finished
  while nobody was watching, then the rest newest-first. The workspace row itself carries the same signal at a
  glance — a spinner while anything inside works, a green dot for finished-unseen answers.
- Unpinned sessions sort by their **branch timestamp, newest first** — the session's own activity or the freshest
  activity of anything inside it. Write in a sub-session and its parent rises with it; move a busy session under an
  idle one and the whole branch moves to its new place at once. Pinned ones keep their places at the head.
- A count badge on every session that has sub-sessions, ★ for pinned, and a highlight on the session open in the main view.
  A session that is working shows a small spinner (a collapsed parent shows it while anything inside it is working);
  when the answer is done the row turns to a **green dot** until you open it. Every row — every depth, sidebar and page —
  carries the time of its branch's newest activity, refreshed live as messages land.
- Right-click a session: the **full shipped menu, kept**: **Open · Rename… · Fork session · Pin / Unpin ·
  Archive / Unarchive · Copy Session ID** — plus the tree's own **Add sub-session… ·
  Add sub-session with a summary… · Move under… · Delete permanently…**
  (a row that is someone's linked sub-session also offers **Remove from sub-sessions**;
  a sub-agent row only offers Open, Rename and Copy ID). Same menu in the sidebar and on the full page.
  Right-click a workspace: **New session here · Rename workspace… · Remove workspace from DSH… ·
  Copy folder path**; the **+** on a workspace row starts a session there. Archiving a running session asks before it stops the work.
- Since 0.7.0 nothing is classic-only: the tree adds (**Add workspace…**, folder path in), renames and removes
  workspaces itself — removing only deregisters it, files and sessions stay on disk. The classic list's session
  menu carries everything the tree can do — *Add sub-session…*, *Add sub-session with a summary…*, *Move under…*,
  *Remove from sub-sessions* on linked rows, and **Show session tree in the sidebar** to switch back — with
  failures shown as a toast at the bottom right.
- Collapsed to the narrow rail, the sidebar shows a single icon that expands it again.
- Archived sessions sit in a collapsed **Archived (n)** group at the bottom of every panel, so you can delete those too.
- Click a session or sub-session to open it. Keyboard: `Enter` open, `Delete` delete, `←` / `→` collapse / expand
  (on the page), `Menu` / `Shift+F10` context menu, `Esc` closes the panel or a menu.
- Expanded / collapsed state is remembered in the browser.
- **Nothing is hard-coded.** The tree is built live from the workspace and session lists the app already has,
  so a workspace you add tomorrow shows up on its own.

![The same tree as a full-width page](docs/shot-1-tree.png)

![Right-click menu on a session in the tree](docs/shot-2-tree-menu.png)

### Rename and sub-sessions

The shipped rename dialog lived inside the Workspaces list the tree replaces, so the tree brings it back —
and adds the sub-session fork:

- Right-click a session → **Rename…** opens a small dialog (input pre-filled and selected, Enter applies,
  errors stay inside the dialog). It renames through the same host call the shipped sidebar uses, without
  opening the session's history.
- Right-click a session → **Add sub-session…** *forks* it: the new session starts with the parent's complete
  conversation context, gets an incremented title ("… (2)"), and opens immediately. In the tree it nests under
  the parent it was created from. A sub-session is an ordinary session — you can keep working in it, rename it,
  archive it, delete it, or create further sub-sessions from it.
- **Add sub-session with a summary…** instead creates an *empty* session in the parent's workspace and hands it one
  briefing as its first message: the parent's title, workspace folder, goal, the outlined prompt/response pairs of
  its recent turns and its open todos — read from the parent's derived cache file, never its transcript. The child
  starts with a clean context that already knows what the parent was about, and its own work stays untouched by
  the parent's history.
- **Move under…** nests an existing ordinary session under another one. The dialog offers only the sessions that
  may take it — never itself, never one of its own descendants, never archived or blank rows — and its children
  move along with it. **Remove from sub-sessions** (offered on any row with a recorded parent) detaches it back to
  its workspace's top level. Only the plugin's link line changes; nothing about the sessions themselves does.
- The parent → child link is the plugin's own record, one JSON file: `~/.dsh/session-tree-links.json`
  (one parent per child, self-links and cycles refused, a move replaces the old parent, writes atomic).
  DSH has no parent link for ordinary sessions; deleting the session-tree plugin later only loses the nesting, never a session.
- Deleting a session **takes its linked sub-sessions with it** — the confirmation dialog lists them by name
  before anything goes.

### Delete permanently

Right-click any session — in the tree **or in the normal sidebar list** — and choose
**Delete permanently…** (red, just above *Archive session*). The "…" button and the trash icon on a tree row do the same.
Since 0.6.0 the shipped menu carries the tree's own entries too, just above the delete one, so nothing is
tree-only anymore — the classic list and the tree offer the same session actions.

<img src="docs/shot-4-sidebar-menu.png" alt="Delete permanently in the shipped session menu" width="230">

A confirmation dialog first asks the host what *would* be removed, and lists it:

<img src="docs/shot-3-confirm.png" alt="Confirmation dialog listing the sub-sessions that go with the session" width="480">

| | |
|---|---|
| **Removed** | the session, **all of its sub-sessions** (sub-agents and linked forks, recursively), their stored logs and cached summaries, their entries in the workspace list, pinned list and archive list, and their sub-session links |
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
 browser (client.js)                         DSH host (index.js → api.js → delete-core.js / links-core.js)
 ───────────────────                         ───────────────────────────────────────────────
 tree  ←─ workspace + session lists the app already has + GET /session-tree/links (the nesting record)
 dialog ── GET  /session-tree/plan ───────→  subtree from the session cache + links, activity per session
 confirm ─ POST /session-tree/delete ─────→  1. refuse if anything runs (or stop it first)
                                             2. remove folders + caches, leaves first
                                             3. update the workspace registry via its own methods
                                             4. refresh the registry's header index, forget the links of removed sessions
 rename ─ host session.rename · fork ─ host session.fork + POST /session-tree/link (record child → parent)
 move/detach ─ POST /session-tree/link { move: true } (new parent, or null for top level)
 empty child ─ host session.create + link + one queued briefing message built from GET /session-tree/knowledge
```

- **Why a host half at all?** A browser cannot delete files, and DSH's session store has no delete operation —
  only archive. The host half removes `~/.dsh/sessions/<workspace>/<session>/` and the matching
  `session_projcache` file, then tells the workspace registry (`detachSession`, `unpinSession`,
  `unarchiveSession`). It never edits `workspace.json` by hand.
- **Which sessions are children?** Two sources. A parent's cache lists its sub-agent children under
  `rows.subagentCatalog`. A *sub-session* (a fork the plugin made, an empty child it created, or a session you
  moved there) is an ordinary session with no host parent link, so it comes from the plugin's own
  `~/.dsh/session-tree-links.json`. The delete walk follows both, and is recursive, cycle-safe and capped.
- **Rename and fork use the host's own APIs**, not a route of their own: `session.rename` (no history open) and
  `session.fork` (the child inherits the parent's context). Only the parent→child *link* is stored, so turning
  the plugin off leaves every session intact and simply stops the nesting from being drawn.
- **Leaves first.** Children are removed before their parent, so the parent's list of children survives until the
  end. If something fails halfway the parent is kept and *the same action can simply be repeated*.
- **Safe to call?** Every route sits behind the app's own connection check. The two writing routes (`delete` and
  `link`) additionally need a custom intent header (`x-session-tree-intent: delete` / `…: link` — so a web page on
  another origin cannot trigger them; browsers would require a pre-flight this server never answers), a JSON body,
  a same-origin `Origin`, and strictly validated session ids (`session-<uuid>` or `<uuid>` only — no path can get
  through). Overlapping deletes are serialised. All paths are checked to lie inside the sessions and cache folders
  before anything is removed, and the link file is written atomically.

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

**On a brand-new DSH.** Install and refresh; that is all. With no workspace yet the sidebar says so and offers
**Add workspace…** (folder path in) right there — no detour through the Classic list. From then on it fills itself.
Nothing is created on disk at install time, and no setting needs changing.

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
- The sidebar tree does not re-implement the shipped list's search across message contents, nor the add-workspace
  dialog. They stay one click away under *Classic list*. (The shipped menus for those open dialogs that live inside the
  region the tree replaces, which is why the tree has its own menu and does not borrow the shipped one.)
- Host sub-agent rows cannot be deleted one by one: the parent keeps listing them, so delete the parent to remove
  its tree. (Linked sub-sessions can be deleted on their own — they are ordinary sessions.)
- The briefing an empty sub-session receives is built from the parent's derived cache (title, goal, turn outline,
  todos), not from its full transcript — by design: the child should start clean *and* informed.
- English, German and Chinese strings.

## Verification

Run on 2026-12-15 against DSH `0.2.2-rc.5` in a real browser session (Playwright); nothing here is simulated except
where noted.

| Check | Result |
|---|---|
| Unit tests (`npm test`) — file logic for delete, for the sub-session link file (record / move / detach / prune) and for knowledge digests (caps, clipping, path safety), HTTP rules (link, move and knowledge routes), ghost hiding and startup sweep, tree building with plugin links (nesting, cycle refusal, re-parent guard, filter, move candidates, branch-timestamp order, flyout priority order, workspace status aggregates, the happening-now and pinned lists, the amber attention glow from the client's
session-status store, done marks via the running→idle store), briefing text, rename/sub-session/move wiring, fork failure mapping, the shipped-menu entries (shown on live rows only, detach only when linked, toast on failure, tree-switch entry in classic mode), workspace add/rename/remove (trimmed input, host calls, error stays in the dialog), string tables (same keys and `{placeholders}` in en / de / zh, no missing or dead key), no BOM or double-encoded text, standalone package rules, host entry as DSH loads it (5 routes + sweep, incl. an empty home), headless sidebar rendering (empty DSH, loading, workspace rows and their status marks, the hover panel: full nesting open, search field, click-through closes, finished-unseen dot; the happening-now rows, the star on every row, the pinned block and the amber “!” marker; rail; the registration
`apply()` incl. a context that cannot serve `uiSession`) | 147 / 147 pass |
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
| **Move under…**, **Add sub-session with a summary…** and the live **last-active-first** re-ordering — confirmed in the running GUI by the user, 2026-12-21 | yes |
| **Rename…**, **Add sub-session…** (fork) and **Remove from sub-sessions** — confirmed in the running GUI by the user, 2026-12-21 | yes |

All session-menu actions were confirmed in the running GUI on 2026-12-21: Rename…, Add sub-session… (the fork),
Add sub-session with a summary…, Move under… / Remove from sub-sessions, and the live last-active-first
re-ordering; the host calls they make (`session.rename`, `session.fork`, `session.create`, `session.prompt`) are
the shipped UI's own. The scripted (Playwright) path stays impossible — the routes sit behind the launch-token
auth gate — and the knowledge briefing's *quality* deserves a human read per session. The 0.4.0 changes
(branch-timestamp sorting and labels, the green finished-answer dot), the 0.5.0 menu completion (Fork, Pin,
Archive, Copy Session ID in every menu), the 0.6.0 classic-list menu entries, the 0.7.0 workspace management
(add / rename / remove in the tree, *Show session tree in the sidebar* in the classic menu), the 0.8.0 hover
sidebar (workspace rows with status marks, flyout panel with search, full nesting and working-first order) and the
0.9.0 *Happening now* list (working / finished-unseen / open-in-view sessions surfaced on the sidebar itself) and
the 0.10.0 star (hover-to-pin on every row, *Pinned sessions* block on the sidebar) and the 0.11.x attention marker
(approval / question / plan-review waiting on you, from the client's own session-status store) are
unit-tested and await their first real-GUI click the same way. Lesson taken the hard way: 0.11.0 read
`ctx.uiSession` without declaring it in the bundle's `inject` list, which cordis punishes by throwing — the whole
sidebar, hover panel included, failed to load. 0.11.1 injects the service, survives a context that cannot serve
it (test-covered) and redraws the marker as the requested blinking “!” arrow. Hover timing, panel placement and the pointer travel
from row into panel are the kind of thing only a live mouse can judge — expect to give that a spin.
What could not be verified here:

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

- `delete-core.js` — file-system logic for delete, no DSH imports, tested against a fixture directory
- `links-core.js` — the sub-session link file (record / prune / expand-a-delete-plan), also pure Node and fixture-tested
- `api.js` — routes and registry cleanup with every host dependency injected
- `index.js` — thin wiring into the DSH web server
- `client.js` — the tree, the dialogs and the menu entries; one self-contained file (bundles load as one module)

Note: `node --test <dir>` fails with `spawn EPERM` inside the DSH sandbox; run the test files directly as `npm test` does.

## License

MIT
