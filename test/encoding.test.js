import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEXT = new Set(['.js', '.json', '.md', '.svg', '.yml', '.gitignore'])
// Local working notes (git-ignored) are not part of the plugin.
const SKIP_FILES = new Set(['STATE.md', 'FINDINGS.md', 'encoding.test.js']) // the last one spells out the patterns
// What UTF-8 text looks like after being decoded as Windows-1252 and encoded again.
const MOJIBAKE = /Ã[\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]|â€|Ã¢|Â[\u0080-\u00bf]/

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else yield full
  }
}

describe('text encoding', () => {
  it('no text file has a BOM or double-encoded characters', async () => {
    const problems = []
    let checked = 0
    for await (const file of walk(root)) {
      const base = path.basename(file)
      if (SKIP_FILES.has(base) || !(TEXT.has(path.extname(file)) || base === '.gitignore')) continue
      const bytes = await readFile(file)
      checked += 1
      const name = path.relative(root, file)
      if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push(`${name}: UTF-8 BOM`)
      const hit = MOJIBAKE.exec(bytes.toString('utf8'))
      if (hit) problems.push(`${name}: double-encoded text near "${hit[0]}"`)
    }
    assert.ok(checked > 15, `expected to check the plugin's files, checked ${checked}`)
    assert.deepEqual(problems, [])
  })

  it('the detector itself recognises the corruption it guards against', () => {
    const corrupted = Buffer.from('gelöscht', 'utf8').toString('latin1') // UTF-8 bytes read as a single-byte encoding
    assert.match(Buffer.from(corrupted, 'utf8').toString('utf8'), MOJIBAKE)
    assert.doesNotMatch('gelöscht, 会话树, “quotes” … —', MOJIBAKE)
  })
})
