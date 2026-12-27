// One standard over time. Each point is a look, and choosing one shows its photo.
// A fine line joins the averages of months with enough ratings, never across a gap.
// Until there are two such months, a quiet line goes from look to look.
// Everything here is also in the list below the chart, as text.
import { hasValue, months } from '../../journal/standards.mjs'
import { dateText, element, group } from '../../ui.mjs'
import { meaningText, sourceText, valueText } from './words.mjs'

const BAND = 32, TOP = 6, AXIS = 30, LEFT = 22, SIZE = 4.5, CHOSEN = 7.5, REACH = 24, MANY = 60
const DAY = 86_400_000
const dayOf = date => Date.parse(date + 'T00:00:00Z') / DAY
const NS = 'http://www.w3.org/2000/svg'
function draw(tag, values = {}, className = '') {
  const node = document.createElementNS(NS, tag)
  for (const [name, value] of Object.entries(values)) node.setAttribute(name, value)
  if (className) node.setAttribute('class', className)
  return node
}
const isPlotted = ({ rating }) => Boolean(rating) && rating.value !== null

// Points of the same value that would cover each other move apart a little
// within the band of that value. xs: sorted. Returns offsets in pixels.
export function spread(xs, near = 2 * SIZE, room = BAND / 2 - SIZE - 2) {
  const offsets = []
  for (let start = 0; start < xs.length;) {
    let end = start + 1
    while (end < xs.length && xs[end] - xs[start] < near) end++
    const count = end - start, step = count > 1 ? Math.min(2 * SIZE, 2 * room / (count - 1)) : 0
    for (let i = 0; i < count; i++) offsets.push((i - (count - 1) / 2) * step)
    start = end
  }
  return offsets
}

// Dates for the axis: the first days of months, few enough to stay readable.
// For a short time, the first and the last day.
export function ticks(from, to, most) {
  const first = new Date(from * DAY), last = new Date(to * DAY)
  const whole = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth()
  const label = (day, options) => dateText(new Date(day * DAY).toISOString().slice(0, 10), options)
  if (from === to) return [{ day: from, text: label(from, { dateStyle: 'medium' }) }]
  if (whole < 3) return [from, to].map(day => ({ day, text: label(day, { month: 'short', day: 'numeric' }) }))
  const step = [1, 2, 3, 6, 12, 24, 60, 120].find(step => whole / step <= most) ?? 240, found = []
  for (let month = first.getUTCMonth(); ; month++) {
    const begins = Date.UTC(first.getUTCFullYear(), month, 1) / DAY, day = Math.max(from, begins)
    if (begins > to) break
    if (day - begins > 15) continue // Too close to the next month.
    if ((step < 12 ? month % step : (first.getUTCFullYear() * 12 + month) % step) !== 0) continue
    const date = new Date(day * DAY)
    found.push({ day, text: date.getUTCMonth() === 0 ? String(date.getUTCFullYear()) : label(day, { month: 'short' }) })
  }
  // Without a January, the first one says the year.
  if (found.length && !found.some(({ text }) => /^\d+$/.test(text))) found[0].text = label(found[0].day, { month: 'short', year: 'numeric' })
  return found
}

// Before two months have an average: the rated days, oldest first, for a line
// from look to look. Several looks of one day count as their average. Empty if
// there is only one day.
export function steps(rows) {
  const days = [...Map.groupBy(rows.filter(hasValue), item => item.date)].map(([date, items]) => {
    const values = items.map(({ rating }) => rating.value)
    return { date, value: values.reduce((a, b) => a + b) / values.length }
  }).sort((a, b) => a.date < b.date ? -1 : 1)
  return days.length > 1 ? days : []
}

// One short sentence, or '' where the chart and the page already say it.
export function summary(rows) {
  const averages = months(rows).filter(item => item.average !== null), count = rows.filter(hasValue).length
  const name = item => dateText(item.month + '-01', { month: 'long', year: 'numeric' }), value = item => item.average.toFixed(1)
  if (averages.length > 1) {
    const first = averages[0], last = averages.at(-1)
    if (averages.every(item => value(item) === value(first))) return 'The monthly average stays at ' + value(first) + '.'
    return 'Monthly average: ' + value(first) + ' in ' + name(first) + ', ' + value(last) + ' in ' + name(last) + '.'
  }
  if (!count) return ''
  return steps(rows).length ? 'Too early for a trend. Keep adding looks.' : 'Rate a look from another day to see a change.'
}

// Neighboring months belong together. A month without an average is a gap.
export function runs(averages) {
  const number = ({ month }) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)), found = []
  for (const item of averages) {
    const last = found.at(-1)
    if (last && number(item) === number(last.at(-1)) + 1) last.push(item); else found.push([item])
  }
  return found
}

// The line alone, for the list. null if there is only one day.
export function tinyLine(rows, width = 64, height = 28) {
  const averages = months(rows).filter(item => item.average !== null)
  const svg = draw('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' })
  const up = value => 2 + (5 - value) / 4 * (height - 4)
  if (averages.length < 2) {
    const days = steps(rows)
    if (!days.length) return null
    const from = dayOf(days[0].date), to = dayOf(days.at(-1).date)
    svg.append(draw('path', { d: 'M' + days.map(({ date, value }) => (2 + (dayOf(date) - from) / (to - from) * (width - 4)) + ' ' + up(value)).join('L') }, 'trend-steps'))
    return svg
  }
  const number = ({ month }) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)), from = number(averages[0]), to = number(averages.at(-1))
  const at = item => (2 + (number(item) - from) / (to - from) * (width - 4)) + ' ' + up(item.average)
  svg.append(...runs(averages).map(run => draw('path', { d: 'M' + run.map(at).join('L') + (run.length === 1 ? 'h.01' : '') }, 'trend-average')))
  return svg
}

// words: gets the summary. pick(row): the look to show in large.
// open(look ID).
export function chart({ node, words, pick, open, signal }) {
  const box = group('trend-plot'), legend = group('trend-legend row'), tip = group('trend-tip')
  tip.hidden = true
  tip.setAttribute('aria-hidden', 'true') // The points say the same.
  node.append(box, legend)
  // chosen: the photo of the point that the person chose. Until then, the latest look.
  let rows = [], standard, width = 0, active = 0, points = [], chosen = null

  function mark({ rating }, x, y, size, more = '') {
    const className = 'trend-mark' + (rating.by === 'person' ? ' own' : '') + (rating.outdated ? ' old' : '') + more
    return rating.by === 'person' ? draw('rect', { x: x - size, y: y - size, width: 2 * size, height: 2 * size, transform: `rotate(45 ${x} ${y})` }, className)
      : draw('circle', { cx: x, cy: y, r: size }, className)
  }
  function key(rating, text) {
    const svg = draw('svg', { width: 16, height: 16, 'aria-hidden': 'true' })
    svg.append(mark({ rating }, 8, 8, SIZE))
    return group('row', svg, element('span', text))
  }

  function show() {
    width = box.clientWidth
    const plotted = rows.filter(isPlotted).toReversed()
    if (!width || !plotted.length) return
    const focused = box.contains(document.activeElement), many = plotted.length > MANY, size = many ? 3 : SIZE
    const height = TOP + 5 * BAND + AXIS, from = dayOf(plotted[0].date), to = dayOf(plotted.at(-1).date)
    const start = LEFT + CHOSEN + 4, end = width - CHOSEN - 4
    const x = day => from === to ? (start + end) / 2 : start + (day - from) / (to - from) * (end - start)
    const y = value => TOP + (5 - value + 0.5) * BAND
    const svg = draw('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'radiogroup', 'aria-label': standard.name + ' over time. Use the arrow keys to move between looks and Enter to open one.' }, many ? 'many' : '')
    for (let value = 1; value <= 5; value++) {
      const label = draw('text', { x: 0, y: y(value) + 5, 'aria-hidden': 'true' })
      label.textContent = value
      svg.append(draw('line', { x1: LEFT, x2: width, y1: y(value), y2: y(value) }, 'trend-grid'), label)
    }
    for (const { day, text } of ticks(from, to, Math.max(2, Math.floor(width / 80)))) {
      const at = x(day), label = draw('text', { x: at, y: height - 6, 'aria-hidden': 'true', 'text-anchor': from !== to && at < 50 ? 'start' : at > width - 30 ? 'end' : 'middle' })
      label.textContent = text
      svg.append(label)
    }

    // One month alone shows no change, so the line goes from look to look.
    // No average is drawn across a gap, and a month between two gaps is a short bar.
    const averages = months(rows).filter(item => item.average !== null)
    if (averages.length === 1) averages.pop()
    const early = averages.length ? [] : steps(rows)
    const middle = ({ month }) => {
      const [year, number] = month.split('-').map(Number)
      return x(Math.min(to, Math.max(from, (Date.UTC(year, number - 1, 1) + Date.UTC(year, number, 1)) / 2 / DAY)))
    }
    const lines = runs(averages).map(run => draw('path', { d: run.length > 1 ? 'M' + run.map(item => middle(item) + ' ' + y(item.average)).join('L') : `M${middle(run[0]) - 8} ${y(run[0].average)}h16` }, 'trend-average'))
    if (early.length) lines.push(draw('path', { d: 'M' + early.map(({ date, value }) => x(dayOf(date)) + ' ' + y(value)).join('L') }, 'trend-steps'))

    points = [1, 2, 3, 4, 5].flatMap(value => {
      const same = plotted.filter(item => item.rating.value === value), xs = same.map(item => x(dayOf(item.date))), offsets = spread(xs, 2 * size)
      return same.map((item, i) => ({ item, x: xs[i], y: y(value) + offsets[i] }))
    }).sort((a, b) => a.x - b.x || a.y - b.y)
    points.forEach((point, index) => {
      const dot = draw('g', { role: 'radio', 'aria-label': dateText(point.item.date) + ': ' + [valueText(point.item.rating), meaningText(point.item.rating, standard)].filter(Boolean).join(', ') + '. ' + sourceText(point.item.rating) })
      dot.append(mark(point.item, point.x, point.y, size))
      dot.addEventListener('focus', () => { chosen = point.item.photo.id; choose(index) })
      point.node = dot
    })
    // A few points lie on the line. Hundreds would hide it, so there it is on top.
    const dots = points.map(point => point.node), ring = draw('g', { 'aria-hidden': 'true' }, 'trend-ring')
    svg.append(...(many ? [...dots, ...lines] : [...lines, ...dots]), ring)

    function choose(index) {
      active = index
      points.forEach(({ node }, i) => { node.setAttribute('tabindex', i === index ? '0' : '-1'); node.setAttribute('aria-checked', String(i === index)) })
      const { item, x, y } = points[index]
      ring.replaceChildren(mark(item, x, y, CHOSEN, ' chosen'))
      tip.hidden = true
      pick(item)
    }
    const nearest = event => {
      const area = svg.getBoundingClientRect(), px = event.clientX - area.left, py = event.clientY - area.top
      const far = point => Math.hypot(point.x - px, point.y - py)
      const best = points.reduce((a, b) => far(b) < far(a) ? b : a)
      return far(best) <= REACH ? best : null
    }
    svg.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return
      const point = nearest(event)
      svg.style.cursor = point ? 'pointer' : ''
      if (point) showTip(point); else tip.hidden = true
    })
    svg.addEventListener('pointerleave', () => { tip.hidden = true })
    svg.addEventListener('click', event => {
      // Screen readers click on a point without a position.
      const point = points.find(item => event.detail === 0 && item.node.contains(event.target)) ?? nearest(event)
      point?.node.focus({ preventScroll: true })
    })
    svg.addEventListener('keydown', event => {
      const next = { ArrowLeft: active - 1, ArrowUp: active - 1, ArrowRight: active + 1, ArrowDown: active + 1, Home: 0, End: points.length - 1 }[event.key]
      if (event.key === ' ') event.preventDefault()
      if (event.key === 'Enter') { event.preventDefault(); open(points[active].item.look) }
      if (next === undefined) return
      event.preventDefault()
      points[Math.min(points.length - 1, Math.max(0, next))].node.focus()
    })
    const latest = plotted.at(-1), held = points.findIndex(({ item }) => item.photo.id === chosen)
    tip.hidden = true
    box.replaceChildren(svg, tip)
    choose(held < 0 ? points.findIndex(({ item }) => item === latest) : held)
    if (focused) points[active].node.focus({ preventScroll: true })

    const kinds = [[plotted.some(({ rating }) => rating.by === 'ai' && !rating.outdated), { by: 'ai' }, 'AI estimate'], [plotted.some(({ rating }) => rating.by === 'person' && !rating.outdated), { by: 'person' }, 'Set by you'],
      [plotted.some(({ rating }) => rating.outdated), { by: 'ai', outdated: true }, 'Earlier wording']].filter(([here]) => here).map(([, rating, text]) => key(rating, text))
    legend.classList.toggle('many', many)
    legend.hidden = kinds.length < 2
    legend.replaceChildren(...(legend.hidden ? [] : kinds))
  }
  function showTip({ item, x, y }) {
    tip.replaceChildren(element('strong', valueText(item.rating)), element('span', dateText(item.date)), element('span', sourceText(item.rating)))
    tip.hidden = false
    tip.style.left = Math.min(Math.max(0, x - tip.offsetWidth / 2), width - tip.offsetWidth) + 'px'
    tip.style.top = (y - tip.offsetHeight - 12 < 0 ? y + 14 : y - tip.offsetHeight - 12) + 'px'
  }
  const observer = new ResizeObserver(() => { if (box.clientWidth !== width) show() })
  observer.observe(box)
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  return { show(nextRows, nextStandard) {
    rows = nextRows
    standard = nextStandard
    words.textContent = summary(rows)
    words.hidden = !words.textContent
    show()
  } }
}
