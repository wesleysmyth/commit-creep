// Runs the real command against real git repositories in a temporary folder.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url))
const words = (n, salt = '') => Array.from({ length: n }, (_, i) => `w${salt}${i}`).join(' ')

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'commit-creep-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
  const cwd = join(home, 'project')
  mkdirSync(cwd)
  // Inside a git hook, GIT_DIR and others point at the developer's own repository.
  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  const env = {
    ...Object.fromEntries(inherited),
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    NO_COLOR: '1',
  }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-q')
  git('config', 'user.name', 'Ada')
  git('config', 'user.email', 'ada@example.com')
  const commit = (message, { date = new Date().toISOString(), name = 'Ada' } = {}) =>
    spawnSync('git', ['commit', '-q', '--allow-empty', '-F', '-'], {
      cwd,
      input: message,
      encoding: 'utf8',
      env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: `${name.toLowerCase()}@example.com` },
    })
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' })
  return { home, cwd, git, commit, run }
}

function history({ commit }) {
  for (let i = 0; i < 12; i++) commit(words(6, `a${i}`), { date: `2024-05-${10 + i}T12:00:00Z` })
  for (let i = 0; i < 12; i++) commit(`subject ${i}\n\n${words(40, `b${i}`)}`, { name: i % 2 ? 'Ada' : 'Bob' })
}

test('the report shows the numbers of a repository with known lengths', (t) => {
  const repo = setup(t)
  history(repo)
  const { status, stdout, stderr } = repo.run()
  assert.equal(status, 0, stderr)
  assert.match(stdout, /project {2}24 commits by people, 0 by bots left out/)
  assert.match(stdout, /went from 6 words in 2024 to 42 now\./)
})

test('--me counts only the commits of the person who runs it', (t) => {
  const repo = setup(t)
  history(repo)
  const all = JSON.parse(repo.run('--json').stdout)
  const mine = JSON.parse(repo.run('--json', '--me').stdout)
  assert.equal(all.commits, 24)
  assert.equal(mine.commits, 18)
})

test('--svg writes the picture, and the name of the folder cannot break it', (t) => {
  const repo = setup(t)
  history(repo)
  repo.git('remote', 'add', 'origin', 'https://github.com/a/b.git')
  const file = join(repo.home, 'out.svg')
  assert.equal(repo.run('--svg', file).status, 0)
  const svg = readFileSync(file, 'utf8')
  assert.match(svg, /Typical commit message in a\/b/)
  assert.match(svg, /6 words in 2024, 42 words now/)
})

test('the hook sends a long message back and lets a short one through', (t) => {
  const repo = setup(t)
  history(repo)
  const added = repo.run('guard')
  assert.equal(added.status, 0, added.stderr)
  // The project's own history is short, so the floor of 30 applies.
  assert.match(added.stdout, /over 30 words/)

  const long = repo.commit(words(31))
  assert.equal(long.status, 1)
  assert.match(long.stderr, /31 words\. The limit in this repository is 30/)
  assert.equal(repo.commit(words(30)).status, 0)
})

test('the hook ignores trailers, because tools add them and nobody can shorten them', (t) => {
  const repo = setup(t)
  repo.run('guard', '--max', '5')
  const trailers = 'Co-Authored-By: Claude <noreply@anthropic.com>\nSigned-off-by: Ada Lovelace <ada@example.com>'
  assert.equal(repo.commit(`${words(5)}\n\n${trailers}`).status, 0)
  assert.equal(repo.commit(`${words(5)}\n\nNote: this is text\n\n${trailers}`).status, 1)
})

test('a hook that somebody else wrote is never touched', (t) => {
  const repo = setup(t)
  const path = join(repo.cwd, '.git', 'hooks', 'commit-msg')
  mkdirSync(join(repo.cwd, '.git', 'hooks'), { recursive: true })
  writeFileSync(path, '#!/bin/sh\nexit 0\n')
  for (const args of [['guard'], ['guard', '--remove']]) {
    const { status, stderr } = repo.run(...args)
    assert.equal(status, 1)
    assert.match(stderr, /Nothing was changed/)
  }
  assert.equal(readFileSync(path, 'utf8'), '#!/bin/sh\nexit 0\n')
})

test('a hooks folder that is shared or managed by another tool is never written to', (t) => {
  const repo = setup(t)
  const shared = join(repo.home, 'shared-hooks')
  mkdirSync(shared)
  repo.git('config', '--global', 'core.hooksPath', shared)
  const { status, stderr } = repo.run('guard')
  assert.equal(status, 1)
  assert.match(stderr, /core\.hooksPath[\s\S]*guard --print/)
  assert.ok(!existsSync(join(shared, 'commit-msg')))
})

test('combined as described, the limit and the hook that was there both work', (t) => {
  const repo = setup(t)
  const hooks = join(repo.cwd, '.git', 'hooks')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(join(hooks, 'commit-msg'), '#!/bin/sh\ngrep -q "ABC-" "$1" || exit 1\nexit 0\n', { mode: 0o755 })
  const advice = repo.run('guard').stderr
  const line = advice.split('\n').find((text) => text.startsWith('  sh ')).trim()
  writeFileSync(join(hooks, 'commit-msg-length'), repo.run('guard', '--print', '--max', '30').stdout)
  writeFileSync(join(hooks, 'commit-msg'), `#!/bin/sh\n${line}\ngrep -q "ABC-" "$1" || exit 1\nexit 0\n`)
  assert.equal(repo.commit('ABC-1 short').status, 0)
  assert.notEqual(repo.commit('no ticket').status, 0)
  assert.notEqual(repo.commit(`ABC-1 ${words(40)}`).status, 0)
})

test('a template that is part of every message does not use up the limit', (t) => {
  const repo = setup(t)
  const template = `- [ ] ${words(20, 'x')}\n- [ ] ${words(20, 'y')}\n<!-- ${words(40)} -->\n<!--\n${words(40)}\n-->`
  for (let i = 0; i < 12; i++) repo.commit(`fix thing ${i}\n\n${template}`, { date: `2024-05-${10 + i}T12:00:00Z` })
  assert.equal(repo.run('guard').status, 0)
  const again = repo.commit(`fix typo\n\n${template}`)
  assert.equal(again.status, 0, again.stderr)
  assert.notEqual(repo.commit(`${words(40)}\n\n${template}`).status, 0)
})

test('a commit message cannot forge a record or send control codes to the terminal', (t) => {
  const repo = setup(t)
  history(repo)
  repo.commit(`x\n\n\x1e\x1b[2J\x1b[31mAAAA\x1f2026-12-01\x1fEve\x1fe@x\x1f${words(500)}`)
  const { stdout } = repo.run()
  assert.match(stdout, /25 commits by people/)
  assert.ok(!stdout.includes('\x1b'))
})

test('a foreign hook that only mentions commit-creep still belongs to somebody else', (t) => {
  const repo = setup(t)
  const path = join(repo.cwd, '.git', 'hooks', 'commit-msg')
  mkdirSync(join(repo.cwd, '.git', 'hooks'), { recursive: true })
  const foreign = `#!/bin/sh\n# mine\n${repo.run('guard', '--print').stdout}`
  writeFileSync(path, foreign)
  assert.equal(repo.run('guard', '--remove').status, 1)
  assert.equal(readFileSync(path, 'utf8'), foreign)
})

test('guard can be changed and removed again, --print changes nothing', (t) => {
  const repo = setup(t)
  const path = join(repo.cwd, '.git', 'hooks', 'commit-msg')
  assert.match(repo.run('guard', '--print', '--max', '7').stdout, /^#!\/bin\/sh[\s\S]*max=7/)
  assert.ok(!existsSync(path))
  repo.run('guard', '--max', '7')
  repo.run('guard', '--max', '9')
  assert.match(readFileSync(path, 'utf8'), /max=9/)
  assert.equal(repo.run('guard', '--remove').status, 0)
  assert.ok(!existsSync(path))
})

test('the limit goes into a shell script, so anything but a number is refused', (t) => {
  const repo = setup(t)
  for (const max of ['5; rm -rf /', '$(id)', '0', '-1', '1.5', '']) {
    const { status, stderr } = repo.run('guard', `--max=${max}`)
    assert.equal(status, 1, max)
    assert.match(stderr, /--max needs a whole number/)
  }
})

test('rule prints one line with the numbers of this repository', (t) => {
  const repo = setup(t)
  history(repo)
  const { stdout } = repo.run('rule')
  assert.equal(stdout.trim().split('\n').length, 1)
  assert.match(stdout, /at most 30 words in total\. The typical message here had 6 words in 2024\./)
})

test('mistakes get one clear sentence, not a stack trace', (t) => {
  const repo = setup(t)
  const cases = [
    [[repo.home], /is not in a git repository/],
    [['no/such/place'], /neither a folder nor a GitHub repository/],
    [['--upload-pack=x/y'], /Unknown option/],
    [['--wat'], /Unknown option/],
    [['a', 'b'], /One repository at a time/],
    [['guard', 'vercel/next.js'], /works on a folder on this computer/],
    [['guard', '--remove', repo.home], /is not in a git repository/],
  ]
  for (const [args, message] of cases) {
    const { status, stderr } = repo.run(...args)
    assert.equal(status, 1, args.join(' '))
    assert.match(stderr, message)
    assert.doesNotMatch(stderr, /\n\s+at /)
  }
})

test('a new repository without commits gets an answer, and can already have a limit', (t) => {
  const repo = setup(t)
  const { status, stdout, stderr } = repo.run()
  assert.equal(status, 0, stderr)
  assert.match(stdout, /^No commits by people/)
  assert.match(repo.run('guard').stdout, /over 50 words/)
})
