// Draws the report as SVG: one paragraph per six months, one dash per word.
import { formatWords } from './core.js'

const COLOR = { field: '#ff6a3d', ink: '#1a0a04', quiet: '#4d1f10', dash: '#8f2b0a' }
const FONT = 'Archivo, system-ui, -apple-system, &quot;Segoe UI&quot;, Helvetica, Arial, sans-serif'
const LINE = 7.5

// The phone version shows every second period, or the text would be unreadable.
const LAYOUTS = {
  wide: { width: 1200, height: 630, margin: 56, top: 252, bottom: 560, every: 1, name: 26, title: 52, label: 19, value: 32 },
  phone: { width: 600, height: 760, margin: 32, top: 290, bottom: 676, every: 2, name: 24, title: 44, label: 22, value: 34 },
}

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Word lengths of ordinary English, repeated, so that the dashes look like text. */
const LENGTHS = [3, 5, 2, 8, 4, 6, 3, 7, 2, 5, 10, 4, 3, 6, 9, 2, 4, 7]

/** Lays out n dashes in lines of the given width. Returns [x, y, length] triples. */
export function paragraph(n, width, scale = 1) {
  const dashes = []
  let x = 0
  let y = 0
  for (let i = 0; i < n; i++) {
    const length = (LENGTHS[i % LENGTHS.length] * 1.5 + 2) * scale
    if (x && x + length > width) {
      x = 0
      y += LINE * scale
    }
    dashes.push([x, y, length])
    x += length + 3.5 * scale
  }
  return dashes
}

/** The largest text size at which the longest paragraph fits, and if none does, more words per dash. */
export function fit(largest, width, height) {
  for (const perDash of [1, 2, 5, 10, 20, 50, 100, 200]) {
    for (const scale of [2.4, 2.1, 1.8, 1.55, 1.3, 1.1, 0.95]) {
      const last = paragraph(Math.round(largest / perDash), width, scale).at(-1)
      if (!last || last[1] + LINE * scale <= height) return { perDash, scale }
    }
  }
  return { perDash: 1000, scale: 1 }
}

const title = ({ before, after }) => {
  if (after.median === null) return ['Too few commits', 'in the last 6 months']
  const now = `${formatWords(after.median)} words now`
  return before.median === null ? [now] : [`${formatWords(before.median)} words in ${before.label},`, now]
}

export function card(name, report, { layout = 'wide' } = {}) {
  const { width, height, margin, top, bottom, every, ...size } = LAYOUTS[layout]
  const periods = report.periods
    .map((period, i) => ({ ...period, i }))
    .filter(({ i }) => (report.periods.length - 1 - i) % every === 0)
  const slot = (width - 2 * margin) / periods.length
  const column = slot - 22
  const { perDash, scale } = fit(Math.max(0, ...periods.map((p) => p.median ?? 0)), column, bottom - top)

  const columns = periods.map(({ label, median, commits, i }, at) => {
    const x = margin + at * slot
    const latest = at === periods.length - 1
    const value = median === null ? 'too few' : formatWords(median)
    const about = `${label}: ${median === null ? 'too few commits' : `${value} words`} (${commits} commits)`
    const dashes = paragraph(median === null ? 0 : Math.max(1, Math.round(median / perDash)), column, scale)
      .map(([dx, dy, length]) => `M${(x + dx).toFixed(1)} ${(top + dy).toFixed(1)}h${length.toFixed(1)}`)
      .join('')
    return `<g class="period" data-period="${i}">
<title>${escape(about)}</title>
<rect x="${x - 6}" y="${top - 84}" width="${slot - 8}" height="${bottom - top + 92}" fill="transparent"/>
<text x="${x}" y="${top - 58}" font-size="${size.label}" fill="${COLOR.quiet}">${escape(label)}</text>
<text x="${x}" y="${top - 22}" font-size="${median === null ? size.label : size.value}" font-weight="${median === null ? 400 : 700}" fill="${COLOR.ink}">${value}</text>
<path d="${dashes}" stroke="${latest ? COLOR.ink : COLOR.dash}" stroke-width="${(4 * scale).toFixed(1)}" fill="none"/>
</g>`
  })

  const lines = title(report)
  const heading = layout === 'wide' ? [lines.join(' ')] : lines
  const headline = heading
    .map((text, i) => `<text x="${margin}" y="${(layout === 'wide' ? 128 : 112) + i * (size.title + 6)}" font-size="${size.title}" font-weight="800" fill="${COLOR.ink}">${escape(text)}</text>`)
    .join('\n')
  const unit = `${perDash === 1 ? 'Each dash is one word' : `Each dash is ${perDash} words`} of the median message.`
  const source = 'github.com/wesleysmyth/commit-creep'
  const footer = layout === 'wide'
    ? `<text x="${margin}" y="${height - 26}" font-size="18" fill="${COLOR.quiet}">${unit} People only, templates left out.</text>
<text x="${width - margin}" y="${height - 26}" font-size="18" text-anchor="end" fill="${COLOR.quiet}">${source}</text>`
    : `<text x="${margin}" y="${height - 28}" font-size="20" fill="${COLOR.quiet}">${unit}</text>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" font-family="${FONT}" aria-label="${escape(`${name}, typical commit message: ${lines.join(' ')}`)}">
<rect width="${width}" height="${height}" fill="${COLOR.field}"/>
<text x="${margin}" y="${layout === 'wide' ? 68 : 56}" font-size="${size.name}" fill="${COLOR.quiet}">Typical commit message in ${escape(name)}</text>
${headline}
${columns.join('\n')}
${footer}
</svg>
`
}
