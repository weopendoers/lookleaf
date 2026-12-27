// The person's own standards. Empty until they write one.
import { hasValue, listStandards, ratedLooks } from '../../journal/standards.mjs'
import { button, element, group, hint } from '../../ui.mjs'
import { tinyLine } from './chart.mjs'
import { EXAMPLES } from './examples.mjs'
import { journalSwitch } from '../journal/index.mjs'
import { latestText } from './words.mjs'

export function list(root, app) {
  const { store, signal, go } = app, heading = element('h1', 'Trends')
  // rated: the rated looks, newest first
  function card(name, more, action, rated = [], icon = ' i-next') {
    const node = button('', action, 'trend-card' + (rated.length ? '' : icon))
    node.append(group('trend-name', element('strong', name), more && element('span', more, 'hint')))
    if (!rated.length) return node
    const figure = group('trend-value', element('span', String(rated[0].rating.value)), ' of 5')
    node.append(...[tinyLine(rated), figure].filter(Boolean))
    return node
  }
  const start = () => [element('h2', 'Add one of these'), group('trend-cards', ...EXAMPLES.map((item, example) => card(item.name, item.low + ' to ' + item.high, () => go('trend-edit', { example }), [], ' i-plus')))]
  function show() {
    const journal = store.get(), standards = listStandards(journal), active = document.activeElement?.dataset.id
    root.replaceChildren(heading, group('row between', journalSwitch(app, 'trends'), button('Add a trend', () => go('trend-edit'), 'primary i-plus')),
      hint('AI rates your own looks, and you see how they change over time.'), ...(standards.length ? [
      group('trend-cards', ...standards.map(item => {
        const rows = ratedLooks(journal, item.id)
        const rated = rows.filter(hasValue)
        const state = rated.length ? latestText(rated[0].rating, item) : 'Not rated yet'
        const node = card(item.name, state, () => go('trend', { id: item.id }), rated)
        node.dataset.id = item.id
        return node
      }))] : start()))
    if (active) root.querySelector('[data-id="' + active + '"]')?.focus()
  }
  store.subscribe(show, signal)
  show()
}
