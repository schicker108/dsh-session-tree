import assert from 'node:assert/strict'
import { access, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFile(path.join(root, file), 'utf8')
const exists = async (file) => {
  try {
    await access(path.join(root, file))
    return true
  } catch {
    return false
  }
}
const pkg = JSON.parse(await read('package.json'))

describe('standalone package', () => {
  it('declares no dependencies of any kind', () => {
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies', 'bundledDependencies']) {
      assert.equal(pkg[field] === undefined || Object.keys(pkg[field]).length === 0, true, `${field} must be empty`)
    }
  })

  it('every export, file entry and the bundle patch points at something that exists', async () => {
    for (const [name, target] of Object.entries(pkg.exports)) {
      if (target.includes('*')) {
        const dir = path.dirname(target)
        assert.ok((await readdir(path.join(root, dir))).length > 0, `${name}: ${dir} is empty`)
      } else {
        assert.equal(await exists(target), true, `export ${name} -> ${target} is missing`)
      }
    }
    for (const entry of pkg.files) {
      if (entry.includes('*')) continue
      assert.equal(await exists(entry), true, `files entry ${entry} is missing`)
    }
    assert.equal(await exists(pkg.dsh.bundle.patch), true, 'bundle patch is missing')
  })

  it('the patch inserts exactly this package', async () => {
    const patch = await read('cordis.patch.yml')
    assert.match(patch, new RegExp(`name:\\s*'${pkg.name.replace('/', '\\/')}'`))
  })

  it('the host half imports only Node built-ins and its own files', async () => {
    for (const file of ['index.js', 'api.js', 'delete-core.js']) {
      const source = await read(file)
      const specifiers = [...source.matchAll(/^\s*import\b[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
      assert.ok(specifiers.length > 0, `${file}: expected imports`)
      for (const specifier of specifiers) {
        assert.ok(specifier.startsWith('node:') || specifier.startsWith('./'), `${file} imports "${specifier}"`)
      }
      assert.doesNotMatch(source, /\b(require|import)\s*\(\s*['"][^.n]/, `${file} must not load packages dynamically`)
    }
  })

  it('the client half loads nothing but react and react-dom (no host UI packages)', async () => {
    const source = await read('client.js')
    const required = [...new Set([...source.matchAll(/\brequire\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]))].sort()
    assert.deepEqual(required, ['react', 'react-dom'])
  })

  it('client.inject names only the packages the bundle actually depends on (slots + injected services)', () => {
    const inject = pkg.dsh.client.inject
    assert.ok(Array.isArray(inject) && inject.length > 0)
    // sidebar/workspace own the slots we register into; ui-session owns the uiSession service
    // the client definition injects for the attention glow (reading it un-injected THROWS).
    for (const name of inject) assert.match(name, /^@deepseek-ai\/dsh-client-ui-(sidebar|workspace|session)$/)
  })

  it('every locale carries a title and description, and the declared detail document exists', async () => {
    for (const lang of ['en', 'de', 'zh']) {
      const locale = JSON.parse(await read(`locale/${lang}.json`))
      assert.ok(locale.meta.title && locale.meta.description, `${lang}: title and description`)
      if (locale.meta.detail) assert.equal(await exists(locale.meta.detail), true, `${lang}: ${locale.meta.detail}`)
    }
    assert.equal(JSON.parse(await read('locale/en.json')).meta.detail, 'docs/DETAIL.md')
  })

  it('the version is a plain semver and the license file is present', async () => {
    assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
    assert.equal(pkg.license, 'MIT')
    assert.match(await read('LICENSE'), /MIT License/)
  })
})
