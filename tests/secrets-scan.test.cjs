const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync, spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')

test('verified public attribution emails are allowed only in the license file', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const source = fs.readFileSync(scanner, 'utf8')
  const block = source.match(/const VERIFIED_UPSTREAM_LICENSE_EMAILS = new Set\(\[([\s\S]*?)\]\)/)
  assert.ok(block, 'Scoped license allowlist exists')
  const email = JSON.parse(block[1].split('\n').map(line => line.trim()).find(line => line.startsWith('"')).replace(/,$/, ''))
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const env = { ...process.env, KB_ROOT: '', FAMILY_ROOT: '' }
  const run = () => spawnSync(process.execPath, [scanner, '--staged', '--block', '--format=json'], { cwd: temp, env, encoding: 'utf8' })
  const write = (name, contents) => fs.writeFileSync(path.join(temp, name), contents)
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    write('THIRD_PARTY_LICENSES.txt', email + '\n')
    execFileSync('git', ['-C', temp, 'add', 'THIRD_PARTY_LICENSES.txt'])
    assert.equal(run().status, 0)
    const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
    write('THIRD_PARTY_LICENSES.txt', email + '\n' + unreviewedEmail + '\n')
    execFileSync('git', ['-C', temp, 'add', 'THIRD_PARTY_LICENSES.txt'])
    assert.equal(run().status, 1, 'Unreviewed license email is blocked')
    write('THIRD_PARTY_LICENSES.txt', email + '\n')
    execFileSync('git', ['-C', temp, 'add', 'THIRD_PARTY_LICENSES.txt'])
    write('other.txt', email + '\n')
    execFileSync('git', ['-C', temp, 'add', 'other.txt'])
    assert.equal(run().status, 1, 'The same email is blocked outside the license file')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('staged scan reads what will be committed, including renames and index-only content', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const env = { ...process.env, KB_ROOT: '', FAMILY_ROOT: '' }
  const run = () => spawnSync(process.execPath, [scanner, '--staged', '--block'], { cwd: temp, env, encoding: 'utf8' })
  const git = (...args) => execFileSync('git', ['-C', temp, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args])
  const file = (name) => path.join(temp, name)
  const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
  const body = Array.from({ length: 30 }, (_, i) => `synthetic line ${i}`).join('\n') + '\n'
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    fs.writeFileSync(file('a.md'), body)
    git('add', 'a.md')
    git('commit', '-q', '-m', 'base')

    // Renamed and edited in the same commit.
    git('mv', 'a.md', 'b.md')
    fs.appendFileSync(file('b.md'), unreviewedEmail + '\n')
    git('add', 'b.md')
    const renamed = git('diff', '--cached', '--name-status').toString()
    assert.match(renamed, /^R\d+/m, 'Fixture is recorded as a rename')
    assert.equal(run().status, 1, 'A renamed and edited file is scanned')
    git('reset', '-q', '--hard', 'HEAD')

    // Staged content differs from the working tree.
    fs.writeFileSync(file('c.md'), unreviewedEmail + '\n')
    git('add', 'c.md')
    fs.writeFileSync(file('c.md'), 'synthetic text\n')
    assert.equal(run().status, 1, 'The staged version is scanned, not the working tree')
    git('reset', '-q', '--hard', 'HEAD')

    // Staged file removed from the working tree only.
    fs.writeFileSync(file('d.md'), unreviewedEmail + '\n')
    git('add', 'd.md')
    fs.rmSync(file('d.md'))
    assert.equal(run().status, 1, 'A staged file missing from the working tree is still scanned')
    git('reset', '-q', '--hard', 'HEAD')

    // Clean staged content passes even if the working tree is dirty.
    fs.writeFileSync(file('e.md'), 'synthetic text\n')
    git('add', 'e.md')
    fs.writeFileSync(file('e.md'), unreviewedEmail + '\n')
    assert.equal(run().status, 0, 'Unstaged edits are not part of the commit')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('staged scan still reads the index when git pathspecs are literal', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
  const run = (extraEnv) => spawnSync(process.execPath, [scanner, '--staged', '--block'], {
    cwd: temp,
    env: { ...process.env, KB_ROOT: '', FAMILY_ROOT: '', ...extraEnv },
    encoding: 'utf8',
  })
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    fs.writeFileSync(path.join(temp, 'notes.md'), unreviewedEmail + '\n')
    execFileSync('git', ['-C', temp, 'add', 'notes.md'])
    assert.equal(run({}).status, 1, 'Baseline: the staged file is blocked')
    assert.equal(run({ GIT_LITERAL_PATHSPECS: '1' }).status, 1, 'Literal pathspecs do not empty the scan')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('staged scan covers a type change from symlink to regular file', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const env = { ...process.env, KB_ROOT: '', FAMILY_ROOT: '' }
  const run = () => spawnSync(process.execPath, [scanner, '--staged', '--block'], { cwd: temp, env, encoding: 'utf8' })
  const git = (args, input) => execFileSync('git', ['-C', temp, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { input, encoding: 'utf8' })
  const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    // Build index entries directly so the fixture does not depend on symlink support.
    const target = git(['hash-object', '-w', '--stdin'], 'target.md').trim()
    git(['update-index', '--add', '--cacheinfo', `120000,${target},link.md`])
    git(['commit', '-q', '-m', 'base'])
    const content = git(['hash-object', '-w', '--stdin'], unreviewedEmail + '\n').trim()
    git(['update-index', '--cacheinfo', `100644,${content},link.md`])
    assert.match(git(['diff', '--cached', '--name-status']), /^T\tlink\.md$/m, 'Fixture is recorded as a type change')
    assert.equal(run().status, 1, 'A symlink replaced by a regular file is scanned')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('staged scan stops when a staged path is missing from the index listing', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const repo = path.join(temp, 'repo')
  // Preloaded module that drops one path from `git ls-files --stage`, so the listing of
  // staged files and the index disagree. The scanner itself is not changed.
  const dropper = path.join(temp, 'drop-index-entry.mjs')
  const run = (preload) => spawnSync(process.execPath, [
    ...(preload ? ['--import', pathToFileURL(dropper).href] : []),
    scanner, '--staged', '--block',
  ], { cwd: repo, env: { ...process.env, KB_ROOT: '', FAMILY_ROOT: '' }, encoding: 'utf8' })
  try {
    fs.mkdirSync(repo)
    fs.writeFileSync(dropper, [
      "import cp from 'node:child_process'",
      "import { syncBuiltinESMExports } from 'node:module'",
      'const real = cp.execFileSync',
      'cp.execFileSync = function (file, args, options) {',
      '  const out = real.call(this, file, args, options)',
      "  if (file === 'git' && Array.isArray(args) && args[0] === 'ls-files' && args.includes('--stage')) {",
      "    return String(out).split('\\0').filter(r => !r.endsWith('\\tnotes.md')).join('\\0')",
      '  }',
      '  return out',
      '}',
      'syncBuiltinESMExports()',
      '',
    ].join('\n'))
    execFileSync('git', ['init', '-q', '-b', 'main', repo])
    fs.writeFileSync(path.join(repo, 'notes.md'), 'synthetic text\n')
    execFileSync('git', ['-C', repo, 'add', 'notes.md'])
    assert.equal(run(false).status, 0, 'Baseline: clean staged file passes')
    const result = run(true)
    assert.equal(result.status, 2, 'A staged path missing from the index stops the scan')
    assert.match(result.stderr, /staged path not found in the index: notes\.md/)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('staged scan from a subdirectory with a relative GIT_DIR reads the same index as git', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
  const run = () => spawnSync(process.execPath, [scanner, '--staged', '--block'], {
    cwd: path.join(temp, 'sub'),
    env: { ...process.env, KB_ROOT: '', FAMILY_ROOT: '', GIT_DIR: '../.git', GIT_WORK_TREE: '..' },
    encoding: 'utf8',
  })
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    fs.mkdirSync(path.join(temp, 'sub'))
    fs.writeFileSync(path.join(temp, 'sub', 'clean.md'), 'synthetic text\n')
    execFileSync('git', ['-C', temp, 'add', 'sub/clean.md'])
    const clean = run()
    assert.equal(clean.status, 0, 'A clean staged file passes: ' + clean.stderr)
    fs.writeFileSync(path.join(temp, 'top.md'), unreviewedEmail + '\n')
    execFileSync('git', ['-C', temp, 'add', 'top.md'])
    assert.equal(run().status, 1, 'A staged file outside the subdirectory is blocked')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('scans run from a subdirectory cover the whole repository even with diff.relative', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const unreviewedEmail = 'contact' + '@' + 'sample.invalid'
  const git = (...args) => execFileSync('git', ['-C', temp, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args])
  const run = (mode) => spawnSync(process.execPath, [scanner, mode, '--block'], {
    cwd: path.join(temp, 'sub'),
    env: { ...process.env, KB_ROOT: '', FAMILY_ROOT: '' },
    encoding: 'utf8',
  })
  try {
    execFileSync('git', ['init', '-q', '-b', 'main', temp])
    fs.mkdirSync(path.join(temp, 'sub'))
    fs.writeFileSync(path.join(temp, 'sub', 'keep.md'), 'synthetic text\n')
    fs.writeFileSync(path.join(temp, 'top.md'), 'synthetic text\n')
    git('add', 'sub/keep.md', 'top.md')
    git('commit', '-q', '-m', 'base')
    git('config', 'diff.relative', 'true')
    fs.writeFileSync(path.join(temp, 'top.md'), unreviewedEmail + '\n')
    git('add', 'top.md')
    assert.equal(run('--staged').status, 1, 'Staged scan sees a file outside the subdirectory')
    assert.equal(run('--files-from-diff').status, 1, 'Diff scan sees a file outside the subdirectory')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('a watchlist root that is set but missing stops the scan with exit 2', () => {
  const scanner = path.resolve(__dirname, '../scripts/secrets-scan.mjs')
  const temp = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), 'files-launcher-scan-test-')))
  assert.ok(temp.startsWith(path.resolve(os.tmpdir()) + path.sep))
  const repo = path.join(temp, 'repo')
  const emptyFamily = path.join(temp, 'family-without-people-csv')
  const run = (extraEnv) => spawnSync(process.execPath, [scanner, '--staged', '--block'], {
    cwd: repo,
    env: { ...process.env, KB_ROOT: '', FAMILY_ROOT: '', ...extraEnv },
    encoding: 'utf8',
  })
  try {
    fs.mkdirSync(repo)
    fs.mkdirSync(emptyFamily)
    execFileSync('git', ['init', '-q', '-b', 'main', repo])
    fs.writeFileSync(path.join(repo, 'notes.txt'), 'synthetic text\n')
    execFileSync('git', ['-C', repo, 'add', 'notes.txt'])
    assert.equal(run({}).status, 0, 'Unset roots keep the structural-only scan')
    assert.equal(run({ KB_ROOT: path.join(temp, 'kb-moved-away') }).status, 2, 'Missing KB_ROOT stops the scan')
    assert.equal(run({ FAMILY_ROOT: emptyFamily }).status, 2, 'FAMILY_ROOT without people.csv stops the scan')
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})
