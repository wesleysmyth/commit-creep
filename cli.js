#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { card } from './lib/card.js'
import { analyze, formatWords, headline, sixMonthPeriods } from './lib/core.js'
import { currentUser, openRepository, readCommits, UserError } from './lib/git.js'
import { hookScript, install, remove, rule } from './lib/guard.js'

const HELP = `See how long your commit messages have become.

  commit-creep [folder or owner/name]   the report (default: this folder)
    --me                                only your own commits
    --svg <file>                        save the picture as SVG
    --json                              the numbers as JSON

  commit-creep guard                    add a git hook that sends long messages back
    --max <words>                       the limit (default: from your history)
    --print                             show the hook, change nothing
    --remove                            remove the hook

  commit-creep rule                     one line for AGENTS.md or CLAUDE.md

Runs on your computer. Only owner/name uses the network, to clone from GitHub.
`

const OPTIONS = {
  me: { type: 'boolean' },
  svg: { type: 'string' },
  json: { type: 'boolean' },
  max: { type: 'string' },
  print: { type: 'boolean' },
  remove: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
}

const useColor = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text)
const percent = (n) => `${Math.round(n * 100)}%`

function report(name, result) {
  const { periods, longest, settingChange: change } = result
  if (!result.commits) return 'No commits by people in the last four years.\n'
  const largest = Math.max(1, ...periods.map((p) => p.median ?? 0))
  const out = ['', paint(1, name) + paint(2, `  ${result.commits} commits by people, ${result.bots} by bots left out`), '']
  periods.forEach(({ label, median, commits }, i) => {
    const bar = '█'.repeat(median === null ? 0 : Math.max(1, Math.round((median / largest) * 48)))
    const value = median === null ? '-' : formatWords(median)
    const note = median === null && commits ? paint(2, `only ${commits} commits`) : ''
    out.push(`  ${paint(2, label)}  ${value.padStart(5)}  ${paint(i === periods.length - 1 ? 33 : 2, bar)}${note}`)
  })
  out.push('', headline(result))
  if (longest) out.push(`The longest has ${longest.words} words: ${longest.hash.slice(0, 10)}, ${longest.date}.`)
  if (change) {
    out.push(
      '',
      `Careful: in ${change.month} the share of commits with a body went from ${percent(change.from)} to ${percent(change.to)}.`,
      'That is often a merge setting that copies pull request text into commits, not longer writing.',
      `The median right after it was ${formatWords(change.medianAfter)} words. Compare with that.`,
    )
  }
  return `${out.join('\n')}\n`
}

function parseLimit(text) {
  if (!/^[1-9]\d{0,4}$/.test(text)) throw new UserError('--max needs a whole number of words, for example --max 50.')
  return Number(text)
}

async function main(argv) {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })
  } catch (error) {
    throw new UserError(`${error.message}\nRun "commit-creep --help".`)
  }
  const { values, positionals } = parsed
  if (values.help) return process.stdout.write(HELP)
  const command = ['guard', 'rule'].includes(positionals[0]) ? positionals.shift() : 'report'
  if (positionals.length > 1) throw new UserError('One repository at a time. Run "commit-creep --help".')

  const target = positionals[0] ?? '.'
  if (command === 'guard' && !existsSync(target)) throw new UserError('guard works on a folder on this computer.')
  if (command === 'guard' && values.remove) return console.log(`Removed ${remove(target)}`)

  const now = Date.now()
  const since = new Date(sixMonthPeriods(now)[0].start).toISOString()
  const repository = await openRepository(target, since, (text) => process.stderr.write(`${text}\n`))
  try {
    let commits = await readCommits(repository.cwd, since)
    let { name } = repository
    if (values.me) {
      const me = currentUser(repository.cwd)
      if (!me.name && !me.email) throw new UserError('--me needs user.name or user.email in your git settings.')
      commits = commits.filter((c) => (me.email && c.email.toLowerCase() === me.email) || (me.name && c.name === me.name))
      name += ', my commits'
    }
    const result = analyze(commits, now)

    if (command === 'rule') return console.log(rule(result))
    if (command === 'guard') {
      const max = values.max === undefined ? result.limit : parseLimit(values.max)
      if (values.print) return process.stdout.write(hookScript(max))
      const path = install(repository.cwd, max)
      if (values.max === undefined && !result.limitFromYear) {
        console.log(result.commits ? 'There are too few commits from 2024 here, so the limit comes from newer ones.' : 'There are no commits yet, so the limit is a guess.')
        console.log('Choose your own with guard --max <words>.')
      }
      return console.log(`Commit messages over ${max} words are now sent back.\nThe hook is ${path}\nIt works in this clone only. To undo it, run guard --remove.`)
    }
    if (values.svg !== undefined) {
      writeFileSync(values.svg, card(name, result))
      process.stderr.write(`Saved ${values.svg}\n`)
    }
    process.stdout.write(values.json ? `${JSON.stringify({ name, ...result }, null, 2)}\n` : report(name, result))
  } finally {
    repository.close()
  }
}

// Leave through exit, so that a temporary clone is removed after Ctrl+C too.
process.once('SIGINT', () => process.exit(130))

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error instanceof UserError ? error.message : error.stack}\n`)
  process.exitCode = 1
})
