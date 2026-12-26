import { card } from './card.js'
import { analyze, BEFORE_YEAR, formatWords, LOG_FORMAT, parseLog, sixMonthPeriods } from './core.js'
import { fetchHistory } from './github.js'

const $ = (id) => document.getElementById(id)
const phone = matchMedia('(max-width: 640px)')
let shown = { name: '', report: null }
let lookUps = 0
let stored = []

// Text from other people only ever enters the page through textContent, or escaped by card().
const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props)
  element.append(...children)
  return element
}

function draw() {
  const { name, report } = shown
  $('picture').innerHTML = card(name, report, { layout: phone.matches ? 'phone' : 'wide' })
  for (const period of $('picture').querySelectorAll('.period')) period.setAttribute('tabindex', '0')
  $('picture').removeAttribute('aria-busy')
}

function show(name, report, note = '') {
  shown = { name, report }
  draw()
  const change = report.settingChange
  $('note').textContent = [
    change &&
      `Careful: in ${change.month} the share of commits with a body went from ${Math.round(change.from * 100)}% to ${Math.round(change.to * 100)}%. That is often a merge setting that copies pull request text into commits, not longer writing. The median right after it was ${formatWords(change.medianAfter)} words, so compare with that.`,
    note,
  ].filter(Boolean).join(' ')
  markBlock()
}

/** Marks the shown project in the chart and names it above, if it is one of the stored ones. */
function markBlock() {
  for (const block of document.querySelectorAll('.bin button')) {
    const pressed = block.dataset.repo === shown.name
    block.setAttribute('aria-pressed', String(pressed))
    if (pressed) $('tip').textContent = block.ariaLabel
  }
}

/** Pages of 100 commits. Most go where the headline looks: the last six months, then 2024. */
function pagesToRead({ start, end }, now) {
  if (end === now) return 5
  return new Date((start + end) / 2).getUTCFullYear() === BEFORE_YEAR ? 3 : 2
}

async function lookUp(text) {
  const name = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+\/(?!\.{1,2}(?:\/|$))[\w.-]+?)(?:\.git|\/.*)?$/.exec(text.trim())?.[1]
  if (!name) return void ($('status').textContent = 'Type it as owner/name, for example vercel/next.js.')
  const known = stored.find(({ repo }) => repo.toLowerCase() === name.toLowerCase())
  if (known) return choose(known)
  // A slow answer must not replace the one the visitor asked for after it.
  const turn = ++lookUps
  $('status').textContent = `Reading ${name} ...`
  $('picture').setAttribute('aria-busy', 'true')
  try {
    const now = Date.now()
    const periods = sixMonthPeriods(now).map((period) => ({ ...period, most: pagesToRead(period, now) }))
    const { commits, read, total } = await fetchHistory(name, periods)
    if (turn !== lookUps) return
    const report = analyze(commits, now)
    if (!report.commits) throw new Error(`${name} has no commits by people in the last four years.`)
    const sampled = read < total
    // The gaps in a sample look like sudden changes.
    if (sampled) report.settingChange = null
    show(name, report, sampled ? `Estimated from ${read} of about ${total} commits. The command below reads all of them, and checks if a merge setting made them longer.` : '')
    $('status').textContent = ''
    history.replaceState(null, '', `?repo=${name}`)
  } catch (error) {
    if (turn !== lookUps) return
    $('status').textContent = error instanceof TypeError ? 'GitHub could not be reached. Check your connection.' : error.message
    $('picture').removeAttribute('aria-busy')
  }
}

function savePicture() {
  const svg = card(shown.name, shown.report)
  const image = new Image()
  image.onload = () => {
    const canvas = make('canvas', { width: 2400, height: 1260 })
    canvas.getContext('2d').drawImage(image, 0, 0, 2400, 1260)
    canvas.toBlob((blob) => {
      const link = make('a', { href: URL.createObjectURL(blob), download: `commit-creep-${shown.name.replace(/[^\w.-]+/g, '-')}.png` })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    })
  }
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const times = (factor) => factor.toFixed(factor < 10 ? 1 : 0)

const BINS = [
  ['shorter', 0, 0.8],
  ['about the same', 0.8, 1.25],
  ['up to 2 times', 1.25, 2],
  ['2 to 3 times', 2, 3],
  ['3 to 5 times', 3, 5],
  ['5 to 10 times', 5, 10],
  ['over 10 times', 10, Infinity],
]

function drawBlocks(projects) {
  const tip = make('p', { id: 'tip' })
  const describe = ({ repo, before, after, factor }) => `${repo}: ${formatWords(before.median)} to ${formatWords(after.median)} words (${times(factor)} times)`
  const bins = BINS.map(([, low, high]) => {
    const bin = make('div', { className: low >= 2 ? 'bin grown' : 'bin' })
    for (const project of projects.filter(({ factor }) => factor >= low && factor < high)) {
      const block = make('button', { type: 'button', ariaLabel: describe(project) })
      block.dataset.repo = project.repo
      block.onpointerenter = block.onfocus = () => (tip.textContent = describe(project))
      block.onclick = () => choose(project)
      bin.append(block)
    }
    return bin
  })
  const labels = BINS.map(([text], i) => make('div', { className: 'bin-label' }, make('b', { textContent: bins[i].childElementCount }), text))
  $('blocks').append(tip, ...bins, ...labels)
  markBlock()
}

function drawTable(projects) {
  const value = { repo: (p) => p.repo.toLowerCase(), before: (p) => p.before.median, after: (p) => p.after.median, factor: (p) => p.factor }
  let sort = { key: 'factor', down: true }
  const render = () => {
    const wanted = $('filter').value.trim().toLowerCase()
    const get = value[sort.key]
    const rows = projects
      .filter(({ repo }) => repo.toLowerCase().includes(wanted))
      .sort((a, b) => (get(a) < get(b) ? -1 : get(a) > get(b) ? 1 : 0) * (sort.down ? -1 : 1))
      .map((p) =>
        make('tr', {},
          make('td', {}, make('button', { type: 'button', textContent: p.repo, onclick: () => choose(p) }), p.settingChange ? ' *' : ''),
          ...[formatWords(p.before.median), formatWords(p.after.median), times(p.factor)].map((textContent) => make('td', { textContent }))),
      )
    $('rows').replaceChildren(...rows)
    for (const button of document.querySelectorAll('[data-sort]')) {
      const active = button.dataset.sort === sort.key
      button.closest('th').ariaSort = active ? (sort.down ? 'descending' : 'ascending') : 'none'
    }
  }
  for (const button of document.querySelectorAll('[data-sort]')) {
    button.onclick = () => {
      const key = button.dataset.sort
      sort = { key, down: sort.key === key ? !sort.down : key !== 'repo' }
      render()
    }
  }
  $('filter').oninput = render
  render()
}

/** Shows one of the stored projects, which were counted completely. */
function choose(project) {
  lookUps++
  show(project.repo, project)
  $('status').textContent = ''
  $('repository').value = project.repo
  history.replaceState(null, '', `?repo=${project.repo}`)
  scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

async function start() {
  const { readOn, projects } = await (await fetch('projects.json')).json()
  stored = projects
  const asked = new URLSearchParams(location.search).get('repo')
  const known = projects.find(({ repo }) => repo.toLowerCase() === asked?.toLowerCase())
  const first = known ?? projects.find(({ repo }) => repo === 'vercel/next.js')
  show(first.repo, first)
  $('repository').value = asked ?? ''
  $('total').textContent = projects.length
  const doubled = projects.filter(({ factor }) => factor >= 2)
  $('doubled').textContent = $('doubled-again').textContent = doubled.length
  $('flagged').textContent = doubled.filter(({ settingChange }) => settingChange).length
  $('read-on').textContent = new Date(readOn).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  drawBlocks(projects)
  drawTable(projects)

  $('look-up').onsubmit = (event) => {
    event.preventDefault()
    lookUp($('repository').value)
  }
  if (asked && !known) lookUp(asked)
}

$('log-command').textContent = `git log --no-merges --since=${new Date(sixMonthPeriods()[0].start).toISOString().slice(0, 10)} --format='${LOG_FORMAT}' > log.txt`
$('log').onchange = async ({ target }) => {
  const [file] = target.files
  if (!file) return
  const report = analyze(parseLog(await file.text()))
  if (!report.commits) return void ($('status').textContent = 'No commits found in that file. Was it made with the command above?')
  show('your repository', report)
  $('status').textContent = ''
  scrollTo({ top: 0 })
}
$('save').onclick = savePicture
$('copy').onclick = async () => {
  await navigator.clipboard.writeText(location.href)
  $('status').textContent = 'Link copied.'
}
phone.addEventListener('change', () => shown.report && draw())
start().catch(() => ($('status').textContent = 'The stored projects could not be loaded. You can still type a repository.'))
