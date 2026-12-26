import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, findSettingChange, headline, isBot, measure, parseLog, quantile, sixMonthPeriods, splitLog, suggestLimit } from '../lib/core.js'

const NOW = Date.parse('2026-12-26T00:00:00Z')
const words = (n, salt = '') => Array.from({ length: n }, (_, i) => `w${salt}${i}`).join(' ')
let serial = 0
const commit = (date, message, name = 'Ada') => ({
  hash: String(++serial).padStart(40, '0'),
  date: `${date}T12:00:00Z`,
  name,
  email: `${name}@example.com`,
  message,
})
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i))
const wordsOf = (commits) => measure(commits).map((c) => c.words)

test('a message with separators inside its own text survives parsing', () => {
  const record = (message) => ['abc', '2024-01-02T03:04:05Z', 'Ada', 'a@x', message, ''].join('\0')
  const log = `${record('subject\n\nodd \x1e\x1f byte\n')}\n${record('second')}\n`
  assert.deepEqual(parseLog(log).map((c) => [c.hash, c.message]), [['abc', 'subject\n\nodd \x1e\x1f byte\n'], ['abc', 'second']])
  // The log arrives in pieces, cut anywhere.
  for (let cut = 0; cut <= log.length; cut++) {
    const { commits, rest } = splitLog(log.slice(0, cut))
    assert.equal(commits.length + parseLog(rest + log.slice(cut)).length, 2)
  }
})

test('subject and body words are counted, blank lines and hidden comments are not', () => {
  assert.deepEqual(wordsOf([commit('2024-01-01', 'fix the bug\n\n<!-- delete this\ntemplate text -->\nit was null')]), [6])
  assert.deepEqual(wordsOf([commit('2024-01-01', 'fix\n\n<!-- never closed, many words here')]), [1])
})

test('a checklist that every commit repeats is not writing, whichever boxes are ticked', () => {
  const list = (i) => `change number ${i}\n\nreason${i}\n- [${i % 2 ? 'x' : ' '}] I read the guide\nCo-Authored-By: Claude <c@x>`
  assert.deepEqual(new Set(wordsOf(many(5, (i) => commit('2024-01-01', list(i))))), new Set([4]))
  // Four commits are not enough to call a line a template.
  assert.ok(wordsOf(many(4, (i) => commit('2024-01-01', list(i)))).every((n) => n > 4))
})

test('a subject that repeats still counts, or every "fix typo" would have no words', () => {
  assert.deepEqual(wordsOf(many(9, () => commit('2024-01-01', 'fix typo'))), Array(9).fill(2))
})

test('bots are left out, people with bot-like names are not', () => {
  for (const name of ['dependabot[bot]', 'renovate-bot', 'github-actions', 'Pull Bot', 'robobun']) assert.ok(isBot(name), name)
  for (const name of ['Abbott', 'Botond', 'Talbot']) assert.ok(!isBot(name), name)
})

test('quantile interpolates like the usual median', () => {
  assert.equal(quantile([3, 1, 2]), 2)
  assert.equal(quantile([4, 1, 2, 3]), 2.5)
  assert.equal(quantile([]), null)
})

test('a repository with known lengths gives exactly those numbers', () => {
  const log = [
    ...many(20, (i) => commit('2024-03-01', words(7, `a${i}`))),
    ...many(20, (i) => commit('2026-10-01', `subject line\n\n${words(98, `b${i}`)}`)),
    ...many(50, () => commit('2026-10-01', words(900), 'renovate[bot]')),
  ]
  const report = analyze(log, NOW)
  assert.equal(report.commits, 40)
  assert.equal(report.bots, 50)
  assert.equal(report.before.median, 7)
  assert.equal(report.after.median, 100)
  assert.equal(headline(report), 'The typical commit message went from 7 words in 2024 to 100 now.')
  assert.deepEqual(
    report.periods.map((p) => [p.label, p.median]),
    [['Jun 2023', null], ['Dec 2023', null], ['Jun 2024', 7], ['Dec 2024', null], ['Jun 2025', null], ['Dec 2025', null], ['Jun 2026', null], ['Dec 2026', 100]],
  )
})

test('the periods end today and join without gaps, also at the end of long months', () => {
  for (const day of ['2026-12-26', '2026-08-31', '2028-02-29', '2027-01-01']) {
    const now = Date.parse(`${day}T10:00:00Z`)
    const periods = sixMonthPeriods(now)
    assert.equal(periods.at(-1).end, now)
    periods.slice(1).forEach(({ start, end }, i) => assert.ok(start === periods[i].end && end > start, day))
    assert.equal(new Set(periods.map((p) => p.label)).size, 8, day)
  }
})

test('the number in the headline is the number of the last column', () => {
  const report = analyze(many(40, (i) => commit(`2026-${i % 2 ? '06-27' : '12-20'}`, words(10 + i))), NOW)
  assert.equal(report.after, report.periods.at(-1))
})

test('too few commits give no number instead of a shaky one', () => {
  const report = analyze(many(9, () => commit('2026-10-01', 'fix')), NOW)
  assert.equal(report.after.median, null)
  assert.equal(headline(report), 'Not enough commits to compare.')
  assert.equal(analyze([], NOW).longest, null)
})

test('squash merges that start to copy pull request text are reported', () => {
  const month = (m) => `2025-${String(m).padStart(2, '0')}-10`
  const log = many(120, (i) => {
    const m = 1 + Math.floor(i / 10)
    return commit(month(m), m < 8 ? `short one (#${i})` : `short one (#${i})\n\n${words(40, `c${i}`)}`)
  })
  const change = findSettingChange(measure(log))
  assert.equal(change.month, '2025-08')
  assert.equal(change.from, 0)
  assert.equal(change.to, 1)
  // Before 2024 it affects both sides of the comparison alike.
  const earlier = log.map((c) => ({ ...c, date: c.date.replace('2025', '2023') }))
  assert.equal(findSettingChange(measure(earlier)), null)
  // The same jump without squash merges is somebody writing more.
  const written = log.map((c) => ({ ...c, message: c.message.replace(/ \(#\d+\)/, '') }))
  assert.equal(findSettingChange(measure(written)), null)
})

test('the suggested limit comes from the project, with a floor that leaves room for a reason', () => {
  assert.equal(suggestLimit(many(10, () => ({ asTheHookCounts: 5 }))), 30)
  assert.equal(suggestLimit(many(101, (i) => ({ asTheHookCounts: i }))), 90)
})

test('a merge setting that changed early in 2024 is not blamed for later growth', () => {
  const month = (m) => new Date(Date.UTC(2023, 8 + m, 5)).toISOString().slice(0, 10)
  const log = Array.from({ length: 28 * 12 }, (_, i) => {
    const m = Math.floor(i / 12)
    return commit(month(m), m < 5 ? `short (#${i})` : `short (#${i})\n\n${words(m < 30 ? 30 : 90, `c${i}`)}`)
  })
  assert.equal(findSettingChange(measure(log)).month, '2024-02')
  assert.equal(analyze(log, NOW).settingChange, null)
})

test('old numbers are not presented as current ones', () => {
  const quiet = analyze(many(20, (i) => commit('2024-03-05', words(6, `q${i}`))), NOW)
  assert.match(headline(quiet), /had 6 words in 2024\. There are too few commits in the last six months/)
  const young = analyze(many(20, (i) => commit('2026-12-05', words(6, `y${i}`))), NOW)
  assert.match(headline(young), /has 6 words now\. There are too few commits from 2024/)
})

test('flat and shrinking projects are not described as growing', () => {
  const pair = (a, b) => ({ before: { label: '2024', median: a }, after: { median: b }, factor: b / a })
  assert.match(headline(pair(8, 9)), /stayed about the same/)
  assert.match(headline(pair(20, 10)), /shrank from 20 words in 2024 to 10 now/)
})
