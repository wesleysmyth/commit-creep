// Everything that talks to git. Arguments are passed as lists, never through a shell.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { LOG_FORMAT, parseLog, splitLog } from './core.js'

export class UserError extends Error {}

export const tryGit = (cwd, ...args) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return ''
  }
}

/** Reads the history record by record, so that very large ones fit in memory. */
export async function readCommits(cwd, since) {
  // git log fails in a repository without commits. For us that is simply an empty history.
  if (!tryGit(cwd, 'rev-parse', '--verify', '--quiet', 'HEAD')) return []
  const args = [
    '-c', 'log.showSignature=false', '-c', 'i18n.logOutputEncoding=UTF-8',
    'log', '--no-merges', '--no-color', `--since=${since}`, `--format=${LOG_FORMAT}`,
  ]
  return new Promise((done, fail) => {
    const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    const commits = []
    let rest = ''
    let error = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      rest += chunk
      const complete = splitLog(rest)
      for (const commit of complete.commits) commits.push(commit)
      rest = complete.rest
    })
    child.stderr.on('data', (chunk) => (error += chunk))
    child.on('error', () => fail(new UserError('git was not found.')))
    child.on('close', (code) => {
      if (code) return fail(new UserError(error.trim() || `git log ended with code ${code}.`))
      commits.push(...parseLog(rest))
      done(commits)
    })
  })
}

const REPOSITORY = /^(?:https:\/\/github\.com\/)?([\w-]+\/(?!\.{1,2}(?:\/|$))[\w.-]+?)(?:\.git|\/)?$/

/**
 * Finds the repository to read: a folder, or owner/name on GitHub. A remote one is
 * cloned without any files into a temporary folder that `close` removes.
 */
export async function openRepository(target, since, say = () => {}) {
  if (existsSync(target) && statSync(target).isDirectory()) {
    const top = tryGit(target, 'rev-parse', '--show-toplevel') || tryGit(target, 'rev-parse', '--absolute-git-dir')
    if (!top) throw new UserError(`${target} is not in a git repository.`)
    return { cwd: resolve(target), name: remoteName(target) || basename(top), close() {} }
  }
  const name = REPOSITORY.exec(target)?.[1]
  if (!name) throw new UserError(`${target} is neither a folder nor a GitHub repository like vercel/next.js.`)
  const folder = mkdtempSync(join(tmpdir(), 'commit-creep-'))
  const close = () => {
    process.off('exit', close)
    rmSync(folder, { recursive: true, force: true })
  }
  process.on('exit', close)
  say(`Reading the commit messages of ${name}, without its files ...`)
  const clone = ['clone', '--quiet', '--bare', '--single-branch', '--filter=tree:0', `--shallow-since=${since}`]
  // GitHub asks for a password when a repository doesn't exist. Fail instead of waiting for one.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  try {
    await promisify(execFile)('git', [...clone, `https://github.com/${name}`, 'history'], { cwd: folder, env })
  } catch (error) {
    close()
    throw new UserError(`Could not read ${name}: ${String(error.stderr || error.message).trim().split('\n').at(-1)}`)
  }
  return { cwd: join(folder, 'history'), name, close }
}

function remoteName(cwd) {
  const url = tryGit(cwd, 'remote', 'get-url', 'origin')
  return /[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1]
}

export const currentUser = (cwd) => ({
  name: tryGit(cwd, 'config', 'user.name'),
  email: tryGit(cwd, 'config', 'user.email').toLowerCase(),
})
