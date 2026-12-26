import test from 'node:test'
import assert from 'node:assert/strict'
import { card, fit, paragraph } from '../lib/card.js'

const report = (medians) => ({
  periods: medians.map((median, i) => ({ label: `P${i}`, commits: median === null ? 3 : 40, median })),
  before: { label: '2024', median: medians[0] },
  after: { median: medians.at(-1) },
})
const dashesIn = (svg) => [...svg.matchAll(/<path d="([^"]*)"/g)].map(([, d]) => (d.match(/M/g) ?? []).length)

test('the picture is exact: one dash for every word', () => {
  assert.deepEqual(dashesIn(card('x', report([7, 31, 150]))), [7, 31, 150])
})

test('very long messages use a coarser unit and say so', () => {
  const svg = card('x', report([200, 3000, 3000, 3000, 3000, 3000, 3000, 3000]))
  assert.match(svg, /Each dash is (?!one)\d+ words/)
  const [short, long] = dashesIn(svg)
  assert.equal(long / short, 15)
})

test('no paragraph runs out of the picture', () => {
  for (const words of [0, 1, 50, 300, 900, 5000]) {
    const { perDash, scale } = fit(words, 114, 308)
    const dashes = paragraph(Math.round(words / perDash), 114, scale)
    assert.ok(dashes.every(([x, y, length]) => x + length <= 114 && y < 308), `${words} words`)
  }
})

test('dashes never touch, so they can be counted', () => {
  const dashes = paragraph(60, 114, 2.4)
  dashes.slice(1).forEach(([x, y], i) => assert.ok(y > dashes[i][1] || x > dashes[i][0] + dashes[i][2]))
})

test('the phone version keeps the newest half year and every second one before it', () => {
  const svg = card('x', report([1, 2, 3, 4, 5, 6, 7, 8]), { layout: 'phone' })
  assert.deepEqual(dashesIn(svg), [2, 4, 6, 8])
})

test('a period without enough commits is named, not drawn as zero', () => {
  const svg = card('x', report([null, 12]))
  assert.match(svg, /too few/)
  assert.deepEqual(dashesIn(svg), [0, 12])
})

test('names are escaped, because they come from other people', () => {
  const svg = card('<script>"&', report([1, 2]))
  assert.ok(!svg.includes('<script>'))
  assert.match(svg, /&lt;script&gt;&quot;&amp;/)
})
