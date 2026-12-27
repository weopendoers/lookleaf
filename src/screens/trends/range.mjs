// The time that the chart shows. The choice stays until the journal closes.

const CHOICES = [[0, 'All time'], [12, 'Last 12 months'], [3, 'Last 3 months']], kept = new WeakMap()
const isPlotted = ({ rating }) => Boolean(rating) && rating.value !== null
const days = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')

// The first day, or '' for all time. From May 31, three months go back to the end of February.
export function since(months, today = new Date()) {
  if (!months) return ''
  const last = new Date(today.getFullYear(), today.getMonth() - months + 1, 0).getDate()
  return days(new Date(today.getFullYear(), today.getMonth() - months, Math.min(today.getDate(), last)))
}
// Only what makes a difference: with some rated looks, and without some others.
export function rangesFor(rows, today) {
  const dates = rows.filter(isPlotted).map(row => row.date)
  return CHOICES.filter(([months]) => !months || dates.some(date => date >= since(months, today)) && dates.some(date => date < since(months, today)))
}

export function rangeSelect(store, id, changed) {
  const node = document.createElement('select'), chosen = kept.get(store) ?? new Map()
  kept.set(store, chosen)
  node.className = 'trend-range'
  node.setAttribute('aria-label', 'Time range')
  node.addEventListener('change', () => { chosen.set(id, Number(node.value)); changed() })
  return { node, filter(rows) {
    const found = rangesFor(rows), months = found.some(([value]) => value === chosen.get(id)) ? chosen.get(id) : 0
    if ([...node.options].map(item => item.value).join() !== found.map(([value]) => value).join()) node.replaceChildren(...found.map(([value, text]) => new Option(text, value)))
    node.value = months
    node.hidden = found.length < 2
    return rows.filter(row => row.date >= since(months))
  } }
}
