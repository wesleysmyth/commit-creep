// A sample from one spot can be off by a factor of seven, so what gets asked matters as much as how it is counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchHistory, spread } from '../site/github.js'

const DAY = 86400000
const entry = (i, parents = 1) => ({
  sha: String(i),
  parents: Array(parents).fill({}),
  author: { type: 'User' },
  commit: { message: `m${i}`, author: { name: 'Ann', email: 'ann@example.com' }, committer: { date: '2026-12-01T00:00:00Z' } },
})

/** Stands in for GitHub: a repository with this many commits in every period. */
function fakeGitHub(t, size, status = 200) {
  const asked = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const query = new URL(url).searchParams
    const page = Number(query.get('page'))
    asked.push([query.get('since').slice(0, 10), page])
    const pages = Math.ceil(size / 100)
    const link = pages > 1 ? `<https://api.github.com/x?per_page=100&page=2>; rel="next", <https://api.github.com/x?per_page=100&page=${pages}>; rel="last"` : null
    const entries = Array.from({ length: Math.min(100, size - (page - 1) * 100) }, (_, i) => entry((page - 1) * 100 + i, i === 0 ? 2 : 1))
    return new Response(JSON.stringify(entries), { status, headers: link ? { link } : {} })
  })
  return asked
}
const periods = [{ start: 0, end: 100 * DAY, most: 1 }, { start: 100 * DAY, end: 200 * DAY, most: 5 }]

test('the pages are spread from the newest to the oldest', () => {
  assert.deepEqual(spread(41, 5), [1, 11, 21, 31, 41])
  assert.deepEqual(spread(9, 2), [1, 9])
  assert.deepEqual(spread(9, 1), [1])
  assert.deepEqual(spread(3, 5), [1, 2, 3])
  for (let pages = 1; pages < 60; pages++) assert.equal(new Set(spread(pages, 5)).size, Math.min(pages, 5))
})

test('a small repository is read completely, without its merge commits', async (t) => {
  const asked = fakeGitHub(t, 70)
  const { commits, read, total } = await fetchHistory('a/b', periods)
  assert.deepEqual([commits.length, read, total, asked.length], [138, 140, 140, 2])
})

test('a big repository is sampled, and says so in the numbers', async (t) => {
  const asked = fakeGitHub(t, 4100)
  const { read, total } = await fetchHistory('a/b', periods)
  assert.deepEqual([read, total], [600, 8200])
  assert.deepEqual(asked.filter(([since]) => since === '1970-04-11').map(([, page]) => page), [1, 11, 21, 31, 41])
})

test('a used up limit is explained', async (t) => {
  fakeGitHub(t, 10, 403)
  await assert.rejects(fetchHistory('a/b', periods), /60 anonymous requests an hour/)
})
