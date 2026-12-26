// The README and the page repeat numbers from site/projects.json. After a new measurement they must follow.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatWords } from '../lib/core.js'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const { projects } = JSON.parse(read('site/projects.json'))
const readme = read('README.md')
const page = read('site/index.html')
const doubled = projects.filter(({ factor }) => factor >= 2)
const flagged = doubled.filter(({ settingChange }) => settingChange).length
const same = projects.filter(({ factor }) => factor >= 0.8 && factor < 1.25).length

test('every row of the README table is what was measured', () => {
  const rows = [...readme.matchAll(/^\| ([\w.-]+\/[\w.-]+) \| (\S+) \| (\S+) \|$/gm)]
  assert.ok(rows.length >= 5)
  for (const [, repo, before, after] of rows) {
    const project = projects.find((p) => p.repo === repo)
    assert.deepEqual([before, after], [formatWords(project.before.median), formatWords(project.after.median)], repo)
  }
})

test('the counts in the README are what was measured', () => {
  assert.ok(readme.includes(`Measured on ${projects.length} of the most starred`))
  assert.ok(readme.includes(`**${doubled.length} of them the typical commit message has at least doubled**`))
  assert.ok(readme.includes(`In ${same} it hardly changed. In ${flagged} of the ${doubled.length}, a merge setting`))
})

test('the page says the same before its script runs', () => {
  const claims = [...page.matchAll(/In (\d+) of (\d+) big/g)]
  assert.equal(claims.length, 2)
  for (const [, some, all] of claims) assert.deepEqual([Number(some), Number(all)], [doubled.length, projects.length])
  for (const [id, number] of [['doubled', doubled.length], ['doubled-again', doubled.length], ['total', projects.length], ['flagged', flagged]]) {
    assert.ok(page.includes(`<span id="${id}">${number}</span>`), id)
  }
})
