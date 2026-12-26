// Counting rules, shared by the command line and the web page. No dependencies, no I/O.

// Separated by NUL, the one character a commit message can't contain. So no message can pretend to be a record.
export const LOG_FORMAT = '%H%x00%cI%x00%an%x00%ae%x00%B%x00'
const FIELDS = 5

// 2024 is the last year before coding agents commonly wrote commits.
export const BEFORE_YEAR = 2024

// A body line found in this many different commits is a template, a checklist
// or a trailer. Nobody wrote it for that commit, so it doesn't count.
export const REPEATED = 5

const MIN_COMMITS = 10

const BOT = /\[bot\]|\bbot\b|-bot$|^bot-|robot|robobun|dependabot|renovate|github-actions|autoroll|roller|automation|weblate|crowdin|transifex/i

export const isBot = (name, email = '') => BOT.test(name) || email.includes('[bot]')

/** The complete commits in a piece of the log, and the text after them. */
export function splitLog(text) {
  const parts = text.split('\0')
  const end = parts.length - 1 - ((parts.length - 1) % FIELDS)
  const commits = []
  for (let i = 0; i < end; i += FIELDS) {
    const [hash, date, name, email, message] = parts.slice(i, i + FIELDS)
    commits.push({ hash: hash.trim(), date, name, email, message })
  }
  return { commits, rest: parts.slice(end).join('\0') }
}

export const parseLog = (text) => splitLog(text).commits

const countWords = (line) => line.split(/\s+/).filter(Boolean).length

const messageLines = (message) =>
  message
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

const isTrailer = (line) => /^[A-Z][A-Za-z]*(-[A-Za-z]+)+: /.test(line)

const fingerprint = (line) => line.toLowerCase().replace(/\[[ x]\]/g, '[]').replace(/\s+/g, ' ')

/** Adds `words`, `hasBody`, `squashed` and `asTheHookCounts` to every commit. The hook sees one message and can't know what repeats. */
export function measure(commits) {
  const lines = commits.map((commit) => messageLines(commit.message))
  const seenIn = new Map()
  for (const [, ...body] of lines) {
    for (const key of new Set(body.map(fingerprint))) seenIn.set(key, (seenIn.get(key) ?? 0) + 1)
  }
  return commits.map((commit, i) => {
    const [subject = '', ...body] = lines[i]
    const written = body.filter((line) => seenIn.get(fingerprint(line)) < REPEATED)
    return {
      ...commit,
      time: Date.parse(commit.date),
      words: written.reduce((sum, line) => sum + countWords(line), countWords(subject)),
      asTheHookCounts: lines[i].filter((line) => !isTrailer(line)).reduce((sum, line) => sum + countWords(line), 0),
      hasBody: written.length > 0,
      squashed: /\(#\d+\)$/.test(subject),
    }
  })
}

/** The q-quantile. With q = 0.5 this is the ordinary median. */
export function quantile(numbers, q = 0.5) {
  if (!numbers.length) return null
  const sorted = [...numbers].sort((a, b) => a - b)
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low)
}

const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0)

const summary = (label, list) => ({
  label,
  commits: list.length,
  median: list.length >= MIN_COMMITS ? quantile(list.map((c) => c.words)) : null,
  bodies: share(list, (c) => c.hasBody),
})

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Eight periods of six months without gaps. The last one ends now, each is named after the month it ends in. */
export function sixMonthPeriods(now = Date.now()) {
  const today = new Date(now)
  const back = (n) => (n ? Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 6 * n, Math.min(today.getUTCDate(), 28)) : now)
  return [7, 6, 5, 4, 3, 2, 1, 0].map((n) => {
    const end = new Date(back(n))
    return { start: back(n + 1), end: back(n), label: `${MONTHS[end.getUTCMonth()]} ${end.getUTCFullYear()}` }
  })
}

/**
 * Squash merges can start to copy the pull request text into the commit from one
 * day to the next. Messages get longer, but nobody writes more. That shows as a
 * sudden rise in the share of commits that have a body.
 */
export function findSettingChange(commits) {
  const months = new Map()
  for (const commit of commits) {
    const key = new Date(commit.time).toISOString().slice(0, 7)
    months.set(key, [...(months.get(key) ?? []), commit])
  }
  const keys = [...months.keys()].sort()
  let best = null
  for (let i = 3; i <= keys.length - 3; i++) {
    // A change before the first year we compare affects both sides alike.
    if (keys[i] < `${BEFORE_YEAR}-01`) continue
    const before = keys.slice(i - 3, i).flatMap((key) => months.get(key))
    const after = keys.slice(i, i + 3).flatMap((key) => months.get(key))
    if (before.length < 20 || after.length < 20) continue
    const from = share(before, (c) => c.hasBody)
    const to = share(after, (c) => c.hasBody)
    const squashed = share(after, (c) => c.squashed)
    if (to - from >= 0.4 && squashed >= 0.5 && (!best || to - from > best.to - best.from)) {
      best = { month: keys[i], from, to, medianAfter: quantile(after.map((c) => c.words)) }
    }
  }
  return best
}

/** The whole report. `now` is a time in milliseconds. */
export function analyze(rawCommits, now = Date.now()) {
  const people = rawCommits.filter((c) => !isBot(c.name, c.email) && c.message.trim())
  const commits = measure(people)
  const periods = sixMonthPeriods(now).map(({ start, end, label }) => summary(label, commits.filter((c) => c.time > start && c.time <= end)))
  const inYear = commits.filter((c) => new Date(c.time).getUTCFullYear() === BEFORE_YEAR)
  const before = summary(String(BEFORE_YEAR), inYear)
  const after = periods.at(-1)
  const enoughInYear = inYear.length >= MIN_COMMITS
  const change = findSettingChange(commits)
  const longest = commits.reduce((max, c) => (!max || c.words > max.words ? c : max), null)

  return {
    commits: commits.length,
    bots: rawCommits.length - people.length,
    periods,
    before,
    after,
    factor: before.median && after.median ? after.median / before.median : null,
    // If messages were as long in 2024 as right after the change, the change explains nothing.
    settingChange: change && change.medianAfter >= 1.25 * before.median ? change : null,
    longest: longest && { hash: longest.hash, date: longest.date.slice(0, 10), words: longest.words },
    limit: suggestLimit(enoughInYear ? inYear : commits),
    limitFromYear: enoughInYear,
  }
}

/** Nine in ten messages were at most this long, but never less than 30 words. */
export function suggestLimit(commits) {
  if (!commits.length) return 50
  return Math.max(30, Math.ceil(quantile(commits.map((c) => c.asTheHookCounts), 0.9)))
}

export const formatWords = (n) => (Number.isInteger(n) ? String(n) : n < 10 ? n.toFixed(1) : String(Math.round(n)))

/** One sentence that says what happened, without saying why. */
export function headline({ before, after, factor }) {
  if (after.median === null && before.median === null) return 'Not enough commits to compare.'
  if (after.median === null) return `The typical commit message had ${formatWords(before.median)} words in ${before.label}. There are too few commits in the last six months to compare.`
  if (before.median === null) return `The typical commit message has ${formatWords(after.median)} words now. There are too few commits from ${before.label} to compare.`
  const then = `${formatWords(before.median)} words in ${before.label}`
  if (factor >= 1.25) return `The typical commit message went from ${then} to ${formatWords(after.median)} now.`
  if (factor <= 0.8) return `The typical commit message shrank from ${then} to ${formatWords(after.median)} now.`
  return `The typical commit message stayed about the same: ${then}, ${formatWords(after.median)} now.`
}
