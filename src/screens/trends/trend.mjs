// One standard: rate looks, see the change, and correct single ratings.
import { listStandards, months, rateByHand, ratedLooks } from '../../journal/standards.mjs'
import { button, dateText, element, group, hint, problem, run } from '../../ui.mjs'
import { monthText } from '../journal/find.mjs'
import { createPictures } from '../pictures.mjs'
import { chart } from './chart.mjs'
import { ratingPanel } from './panel.mjs'
import { pickedLook } from './picked.mjs'
import { rangeSelect } from './range.mjs'
import { looksText, scaleText, sourceText, valueText } from './words.mjs'

const PAGE = 60 // looks in the list at first
// A long question is still the headline, only smaller, so that the rest stays in view.
const sizeOf = name => name.length > 120 ? 'longer' : name.length > 30 ? 'long' : ''

export function trend(root, app) {
  const { store, params, go, back, signal } = app, { id } = params
  const find = () => listStandards(store.get()).find(item => item.id === id)
  const pictures = createPictures(app), heading = element('h1'), scale = hint('')
  const change = button('Change the wording', () => go('trend-edit', { id }), 'act i-edit'), open = look => go('look', { id: look })
  const large = pickedLook({ pictures, open }), drawn = group('stack'), told = element('p')
  const range = rangeSelect(store, id, () => show())
  // The photo and the chart fit on one screen, so a tap on a point shows its look at once.
  const plot = group('trend-chart', large.node, group('stack', range.node, drawn, told)), looks = element('section', '', 'trend-looks'), report = problem()
  const panel = ratingPanel(app, { id, standard: find, rows: () => ratedLooks(store.get(), id) })
  let limit = PAGE, editing = null

  // A row stays the same element while nothing in it changes. So the pictures
  // do not blink and the focus stays while other looks are being rated.
  const kept = new Map() // photo ID: {state, node}
  function row(item) {
    const { photo, look, date, rating } = item, state = JSON.stringify([look, date, rating, editing === photo.id])
    if (kept.get(photo.id)?.state === state) return kept.get(photo.id).node
    const picture = kept.get(photo.id)?.picture ?? pictures.frame(photo, '', { small: true })
    const node = element('li'), day = dateText(date), card = button('', () => open(look), 'trend-look')
    card.setAttribute('aria-label', 'Open look from ' + day)
    card.append(picture)
    const correct = button(rating ? 'Change' : 'Rate', () => { editing = editing === photo.id ? null : photo.id; show(); focus(photo.id) }, 'act i-edit')
    correct.setAttribute('aria-expanded', String(editing === photo.id))
    correct.setAttribute('aria-label', (rating ? 'Change rating' : 'Rate by hand') + ', look from ' + day)
    correct.dataset.photo = photo.id
    const words = group('trend-words', element('strong', valueText(rating)), element('span', day), rating && (rating.by === 'ai' || rating.outdated) && element('span', sourceText(rating), 'hint'))
    words.addEventListener('click', () => open(look)) // The picture is the button for keyboards and screen readers.
    node.append(card, words, correct)
    if (editing === photo.id) {
      const pick = (value, text, label) => {
        const choice = button(text, () => run(choice, '', report, async () => {
          await store.update((journal, clock) => rateByHand(journal, clock, id, photo.id, value))
          editing = null
          show()
          focus(photo.id)
        }))
        choice.setAttribute('aria-label', label)
        choice.setAttribute('aria-pressed', String(Boolean(rating) && !rating.outdated && rating.value === value && (value !== null || rating.by === 'person')))
        return choice
      }
      const choices = group('trend-choices', ...[1, 2, 3, 4, 5].map(value => pick(value, String(value), value + ' of 5')), pick(null, 'Leave out', 'Leave this look out'))
      choices.setAttribute('role', 'group')
      choices.setAttribute('aria-label', 'Your rating for the look from ' + day)
      node.append(choices)
    }
    kept.set(photo.id, { state, node, picture })
    return node
  }
  const focus = photo => looks.querySelector('[data-photo="' + photo + '"]')?.focus({ preventScroll: true })

  function showLooks(rows) {
    // One average alone has nothing to compare with, as in the chart.
    const found = months(rows).filter(item => item.average !== null), averages = new Map(found.length > 1 ? found.map(item => [item.month, item.average]) : []), active = document.activeElement
    const shown = rows.slice(0, limit)
    looks.hidden = !rows.length
    looks.replaceChildren(element('h2', 'Looks'), report.node, ...[...Map.groupBy(shown, item => item.date.slice(0, 7))].map(([month, items]) => {
      const part = group('stack'), list = element('ul'), average = averages.get(month)
      list.append(...items.map(row))
      part.append(element('h3', monthText(month)), ...(average ? [hint('Average ' + average.toFixed(1))] : []), list)
      return part
    }))
    if (rows.length > limit) looks.append(button('Show all ' + looksText(rows.length), () => { limit = Infinity; show() }))
    if (looks.contains(active) && active !== document.activeElement) active.focus({ preventScroll: true })
  }

  function show() {
    const item = find()
    if (!item) {
      root.replaceChildren(heading, button('Go to Trends', () => go('trends', {}, { replace: true })))
      heading.className = ''
      heading.textContent = 'This trend was deleted'
      return
    }
    heading.textContent = item.name
    heading.className = sizeOf(item.name)
    scale.textContent = scaleText(item)
    scale.hidden = !scale.textContent
    const rows = ratedLooks(store.get(), id)
    panel.show()
    plot.hidden = !rows.some(({ rating }) => rating && rating.value !== null)
    const shown = range.filter(rows)
    drawing.show(shown, item)
    showLooks(rows)
  }
  const drawing = chart({ open, signal, node: drawn, words: told, pick: row => large.show(row, find()) })
  root.append(group('row between trend-top', button('Trends', () => back('trends'), 'quiet back'), change), heading, scale, panel.node, plot, looks)
  store.subscribe(show, signal)
  show()
}
