#!/usr/bin/env node
/**
 * Read-only check: does this DSH home look like the layout @local/session-tree was built for?
 *
 *   node scripts/doctor.js            uses $DSH_HOME, falling back to ~/.dsh
 *   node scripts/doctor.js <dsh-home>
 *
 * It never writes anything. Exit code 0 = layout recognised (or a fresh install with no sessions yet),
 * 1 = something looks different and the delete is better left unused until it is understood.
 */
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createSessionStore } from '../delete-core.js'

const home = process.argv[2] || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const store = createSessionStore({ home })
const lines = []
let problems = 0
const say = (mark, text) => lines.push(`${mark} ${text}`)
const ok = (text) => say('ok  ', text)
const note = (text) => say('note', text)
const bad = (text) => { problems += 1; say('FAIL', text) }

lines.push(`DSH home: ${home}`)

let layout
try {
  layout = await store.layout()
} catch (error) {
  bad(`could not read the home directory: ${error.message}`)
}

if (layout) {
  if (!layout.sessionsRootExists) {
    note(`no sessions folder yet (${layout.sessionsRoot}) - normal on a fresh DSH; the tree will fill as you work`)
  } else {
    ok(`sessions folder found: ${layout.workspaceFolders} workspace folder(s), ${layout.topLevelSessions} session(s), ${layout.subSessions} sub-session(s)`)
    if (layout.unexpectedFolderNames > 0) bad(`${layout.unexpectedFolderNames} folder(s) under sessions/ are not named like session ids - this DSH may store sessions differently`)
    if (layout.cacheRootExists) {
      ok(`session cache folder found: ${layout.cacheFiles} file(s)`)
      if (layout.foldersWithoutCache > 0) note(`${layout.foldersWithoutCache} session folder(s) have no cache file (a delete still removes the folder)`)
      if (layout.cachesWithoutFolder > 0) note(`${layout.cachesWithoutFolder} cache file(s) have no session folder (left over from earlier deletes or crashes; harmless)`)
    } else {
      note('no session cache folder - sub-sessions cannot be discovered from it, and a delete removes folders only')
    }
  }
}

try {
  const registry = JSON.parse(await readFile(path.join(home, 'storages', 'workspace.json'), 'utf8'))
  const workspaces = Object.values(registry?.tables?.workspaces ?? {})
  if (!Array.isArray(registry?.global?.workspaceIds)) bad('workspace.json has no global.workspaceIds - the registry layout differs')
  else ok(`workspace registry found: ${workspaces.length} workspace(s), ${registry.global.archivedSessionIds?.length ?? 0} archived, ${registry.global.pinnedSessionIds?.length ?? 0} pinned`)
} catch (error) {
  if (error?.code === 'ENOENT') note('no workspace registry yet - normal on a fresh DSH')
  else bad(`workspace.json could not be read: ${error.message}`)
}

lines.push(problems === 0 ? 'Result: layout recognised.' : `Result: ${problems} problem(s) - see FAIL lines above.`)
console.log(lines.join('\n'))
process.exitCode = problems === 0 ? 0 : 1
