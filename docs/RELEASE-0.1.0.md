First release.

**Session tree** — a new sidebar panel showing every workspace with its sessions and every session with its
sub-sessions, filterable, built live from the lists the app already has (new workspaces appear on their own).

**Delete permanently…** — in the session right-click menu (tree *and* the normal sidebar list). Removes the session
and all of its sub-sessions, their logs and cached summaries, and their entries in the workspace, pinned and archive
lists. Files the sessions created in your workspace are never touched. Irreversible; running work is stopped only if
you confirm.

Requires a DSH build with the workspace sidebar slots (developed against `0.2.2-rc.5`). See the README for what was
verified live and what was not.
