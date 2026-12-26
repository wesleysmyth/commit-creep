// A commit-msg hook that sends long messages back. Plain sh, so commits don't need Node.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { formatWords } from './core.js'
import { tryGit, UserError } from './git.js'

const MARK = '# Installed by commit-creep: https://github.com/wesleysmyth/commit-creep'

export const hookScript = (max) => `#!/bin/sh
${MARK}
# Remove it with "commit-creep guard --remove" or delete this file.
max=${max}
[ -f "$(git rev-parse --git-dir)/MERGE_HEAD" ] && exit 0
words=$(sed -e '/^# -* >8 -*$/,$d' -e '/^#/d' -e 's/<!--.*-->//g' -e '/<!--/,/-->/d' "$1" | grep -vE '^[A-Z][A-Za-z]*(-[A-Za-z]+)+: ' | wc -w | tr -d ' ')
[ "$words" -le "$max" ] && exit 0
cat >&2 <<EOF
Commit message too long: $words words. The limit in this repository is $max.
Write it again in at most $max words: what changed and why.
Leave out lists of files, test results and a summary of the diff.
EOF
exit 1
`

// The script ends with exit, so pasting it into another hook would switch one of the two off.
const COMBINE = `To use both, save the output of "guard --print" as commit-msg-length in the same folder
and add this line near the top of the commit-msg hook there:
  sh "$(dirname "$0")/commit-msg-length" "$1" || exit 1`

/**
 * With core.hooksPath, hooks live in a folder that other tools manage or that every
 * repository on the computer shares. A limit for one repository doesn't belong there.
 */
function hookPath(cwd) {
  const shared = tryGit(cwd, 'config', 'core.hooksPath')
  if (shared) {
    throw new UserError(`Your git hooks are managed in ${shared} (core.hooksPath). Nothing was changed.\n${COMBINE}`)
  }
  const path = tryGit(cwd, 'rev-parse', '--git-path', 'hooks/commit-msg')
  if (!path) throw new UserError(`${cwd} is not in a git repository.`)
  return resolve(cwd, path)
}

const isOurs = (path) => readFileSync(path, 'utf8').split('\n')[1] === MARK

export function install(cwd, max) {
  const path = hookPath(cwd)
  if (existsSync(path) && !isOurs(path)) {
    throw new UserError(`${path} already exists and is not from commit-creep. Nothing was changed.\n${COMBINE}`)
  }
  mkdirSync(dirname(path), { recursive: true })
  // 'wx' also refuses a dangling link, which existsSync calls missing.
  writeFileSync(path, hookScript(max), { flag: existsSync(path) ? 'w' : 'wx' })
  chmodSync(path, 0o755)
  return path
}

export function remove(cwd) {
  const path = hookPath(cwd)
  if (!existsSync(path)) throw new UserError('There is no commit-msg hook to remove.')
  if (!isOurs(path)) throw new UserError(`${path} is not from commit-creep. Nothing was changed.`)
  rmSync(path)
  return path
}

/** One line for AGENTS.md or CLAUDE.md, with this repository's own numbers. */
export function rule({ before, limit }) {
  const usual = before.median === null ? '' : ` The typical message here had ${formatWords(before.median)} words in ${before.label}.`
  return `- Commit messages: at most ${limit} words in total.${usual} Say what changed and why. Leave out lists of files, test results and a summary of the diff.`
}
