# Publishing checklist — GitHub and the DSH Plugin Marketplace

Nothing in this file has been run for you: the repository is prepared locally, but **creating the GitHub repository,
pushing, and tagging need your GitHub account** and are left to you.

## 1. Before you push

- [ ] `npm test` is green (32 tests).
- [ ] `npm pack --dry-run` lists the runtime files, locale, icon, README, LICENSE and `docs/` (screenshots included) and
      none of `STATE.md`, `FINDINGS.md`, `test/` (see `files` in `package.json`).
      Inside the DSH sandbox npm cannot write its global cache; use `--cache <temp dir>`.
- [ ] Screenshots in `docs/` show **sample data only** (workspace names `web-shop` / `api-gateway` / `notes`, generic
      titles). They were captured from the real UI with labels swapped just before capture. If you retake any, do the
      same — real session titles and local paths must not be published. Also keep the sidebar footer (credits,
      usage, account) out of frame.
- [ ] `locale/en.json` → `meta.detail` points at `docs/DETAIL.md`, which is exactly one image line (`preview.svg`,
      640 × 300, no text). The Plugins page loads it from `/api/plugin-manager/detail-file`.
- [ ] `package.json` → `repository`, `homepage`, `bugs` match the repo you create. They assume
      `github.com/schicker108/dsh-session-tree`; change them if you use another name or account.

## 2. Create the repository and push

```powershell
cd <path-to>\session-tree
# the repository was already initialised and has one commit; if not:  git init -b main; git add -A; git commit -m "Session Tree 0.1.0"
gh repo create schicker108/dsh-session-tree --public --source . --remote origin --description "DeepSeek Harness: sidebar session tree (workspaces > sessions > sub-sessions) with permanent delete" --push
gh repo edit schicker108/dsh-session-tree --add-topic dsh-plugin --add-topic deepseek-harness --add-topic sessions
git tag v0.1.0
git push origin v0.1.0
gh release create v0.1.0 --title "Session Tree 0.1.0" --notes-file docs/RELEASE-0.1.0.md
```

Without the GitHub CLI: create an empty public repo `dsh-session-tree` in the web UI, then
`git remote add origin https://github.com/schicker108/dsh-session-tree.git && git push -u origin main`, and add the
topics under *About → Topics*.

## 3. Marketplace

The [DSH Plugin Marketplace](https://github.com/bradeGithub/DSH-Plugins-Marketplace) lists repositories by the GitHub
topic **`dsh-plugin`** — adding that topic (step 2) is the listing. Users can then install from the Marketplace, or
directly with *Plugins → Add plugin*:

```
git+https://github.com/schicker108/dsh-session-tree.git
```

The package is `"private": true` on purpose: that only blocks an accidental `npm publish`; git-URL installs are
unaffected (same as the sibling plugins).

## 4. After the first release

- Install it once from the git URL on a clean profile, hard-refresh the GUI (`Ctrl+Shift+R`), and check the
  *Session tree* icon appears and the *Delete permanently…* entry shows in the session menu.
- Version bumps: edit `package.json`, tag `vX.Y.Z`, and add notes. Linked local installs update without a reinstall
  (host-side changes hot-reload; client changes need the hard refresh).
- If DSH changes the session store layout, update `docs/HOST-NOTES.md` and `delete-core.js` together; the tests in
  `test/delete-core.test.js` build a fixture of the layout and will fail loudly.
