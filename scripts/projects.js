// Measures the projects in scripts/projects.txt and writes site/projects.json.
// Usage: node scripts/projects.js [folder with bare clones named owner_name.git]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, sixMonthPeriods } from '../lib/core.js'
import { openRepository, readCommits } from '../lib/git.js'

const ENOUGH = 60
const root = fileURLToPath(new URL('..', import.meta.url))
const names = readFileSync(join(root, 'scripts/projects.txt'), 'utf8').split('\n').filter(Boolean)
const now = Date.now()
const since = new Date(sixMonthPeriods(now)[0].start).toISOString()

async function one(name) {
  const local = process.argv[2] && join(process.argv[2], `${name.replace('/', '_')}.git`)
  const repository = await openRepository(local && existsSync(local) ? local : name, since)
  try {
    const { periods, before, after, factor, settingChange } = analyze(await readCommits(repository.cwd, since), now)
    const tidy = ({ label, commits, median }) => ({ label, commits, median })
    if (before.commits < ENOUGH || after.commits < ENOUGH) return null
    return { repo: name, factor, before: tidy(before), after: tidy(after), settingChange, periods: periods.map(tidy) }
  } finally {
    repository.close()
  }
}

const results = []
const queue = [...names]
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const name = queue.shift()
      try {
        results.push(await one(name))
      } catch (error) {
        console.error(`${name}: ${error.message}`)
      }
    }
  }),
)
const projects = results.filter(Boolean).sort((a, b) => b.factor - a.factor || a.repo.localeCompare(b.repo))
writeFileSync(join(root, 'site/projects.json'), `${JSON.stringify({ readOn: new Date(now).toISOString().slice(0, 10), projects })}\n`)
console.log(`${projects.length} of ${names.length} projects have enough commits. At least doubled: ${projects.filter((p) => p.factor >= 2).length}`)
