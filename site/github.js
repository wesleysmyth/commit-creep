// Reads commit messages through GitHub's API, without a login. 60 requests an hour are free, so big
// repositories are sampled. Pages next to each other are the work of a few days and a few people,
// that's why the sample is spread over the whole period.

/** Page numbers from the first to the last with even gaps, or all of them if there are few. */
export const spread = (pages, most) =>
  pages <= most
    ? Array.from({ length: pages }, (_, i) => i + 1)
    : Array.from({ length: most }, (_, i) => 1 + Math.round((i * (pages - 1)) / Math.max(1, most - 1)))

/**
 * Each period needs start and end in milliseconds and `most`, the pages of 100 commits to read at most.
 * `total` is rounded up to full pages where not everything was read.
 */
export async function fetchHistory(name, periods) {
  const parts = await Promise.all(
    periods.map(async (period) => {
      const first = await fetchPage(name, period, 1)
      const rest = await Promise.all(spread(first.pages, period.most).slice(1).map((page) => fetchPage(name, period, page)))
      const entries = [first, ...rest].flatMap((page) => page.entries)
      return { entries, total: first.pages > period.most ? first.pages * 100 : entries.length }
    }),
  )
  const entries = parts.flatMap((part) => part.entries)
  return { commits: entries.filter(({ parents }) => parents.length < 2).map(toCommit), read: entries.length, total: parts.reduce((sum, part) => sum + part.total, 0) }
}

async function fetchPage(name, { start, end }, page) {
  const [since, until] = [start, end].map((time) => new Date(time).toISOString())
  const url = `https://api.github.com/repos/${name}/commits?per_page=100&since=${since}&until=${until}&page=${page}`
  const answer = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } })
  if (answer.status === 404) throw new Error(`GitHub has no public repository ${name}.`)
  if (answer.status === 409) throw new Error(`${name} has no commits yet.`)
  if (answer.status === 403 || answer.status === 429) {
    const reset = Number(answer.headers.get('x-ratelimit-reset')) * 1000
    const when = reset ? ` until ${new Date(reset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''
    throw new Error(`GitHub allows 60 anonymous requests an hour, enough for 2 or 3 big repositories. Yours are used up${when}. The command below has no such limit.`)
  }
  if (!answer.ok) throw new Error(`GitHub answered with an error (${answer.status}). Try again in a minute.`)
  const last = /[?&]page=(\d+)[^>]*>; rel="last"/.exec(answer.headers.get('link') ?? '')
  return { entries: await answer.json(), pages: last ? Number(last[1]) : 1 }
}

const toCommit = ({ sha, commit, author }) => ({
  hash: sha,
  date: commit.committer.date,
  name: author?.type === 'Bot' ? `${commit.author.name} [bot]` : commit.author.name,
  email: commit.author.email,
  message: commit.message,
})
