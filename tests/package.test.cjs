const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')

test('the install archive contains runtime licenses and the App Store changelog only', () => {
  const root = path.resolve(__dirname, '..')
  const version = require('../package.json').version
  execFileSync(process.execPath, [path.join(root, 'scripts/package.mjs')], { cwd: root, stdio: 'pipe' })
  const names = execFileSync('tar', ['-tzf', `files_launcher-${version}.tar.gz`], { cwd: path.join(root, 'build'), encoding: 'utf8' }).trim().split(/\r?\n/)
  for (const required of ['files_launcher/CHANGELOG.md', 'files_launcher/LICENSE', 'files_launcher/NOTICE', 'files_launcher/THIRD_PARTY_LICENSES.txt', 'files_launcher/SHA256SUMS']) {
    assert.ok(names.includes(required), `Missing ${required}`)
  }
  assert.ok(names.every(name => name.startsWith('files_launcher/') && !name.includes('..')))
  assert.ok(names.every(name => !/^files_launcher\/(?:tests|node_modules|js\/src)\//.test(name)))
})

test('text files are checked out with LF so the recorded bundle and lockfile hashes match on Windows', () => {
  const files = ['js/main.js', 'js/main.js.LICENSE.txt', 'package-lock.json', 'THIRD_PARTY_LICENSES.txt', 'scripts/license-overrides/manifest.json', '.githooks/pre-commit']
  // Use a throwaway repository so this also runs from a source archive without .git.
  const temp = mkdtempSync(path.join(tmpdir(), 'files-launcher-attributes-'))
  let output
  try {
    execFileSync('git', ['init', '-q', temp])
    copyFileSync(path.join(__dirname, '../.gitattributes'), path.join(temp, '.gitattributes'))
    output = execFileSync('git', ['-C', temp, 'check-attr', '-z', 'eol', '--', ...files], { encoding: 'utf8' }).split('\0')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  const values = Object.fromEntries(files.map((_, index) => [output[index * 3], output[index * 3 + 2]]))
  assert.deepEqual(values, Object.fromEntries(files.map(file => [file, 'lf'])))
})

test('workflows take the archive version from package.json instead of repeating it', () => {
  const directory = path.join(__dirname, '../.github/workflows')
  for (const name of readdirSync(directory)) {
    assert.doesNotMatch(readFileSync(path.join(directory, name), 'utf8'), /files_launcher-\d/, name)
  }
})
