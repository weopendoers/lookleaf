// The looks: a calendar, or a list with search. This device remembers which.
import { isInstalled, isSafari } from '../../device.mjs'
import { listLooks, today } from '../../journal/edit.mjs'
import { button, element, group, switcher } from '../../ui.mjs'
import { BACKUP_REMINDER, DRIVE_SETTINGS, JOURNAL_VIEW } from '../../names.mjs'
import { createPictures } from '../pictures.mjs'
import { cardKey, chooseMonth, createLooks, lookCard, nothingFound, searchRow } from './browse.mjs'
import { createCalendar } from './calendar.mjs'
import { MONTHS, byMonth, findLooks, monthText } from './find.mjs'
import { addMonths, monthOf } from './month.mjs'
import { journalSwitch } from './switch.mjs'

const FEW = 3
// The view, the month and the search stay while the journal is open, so that
// Back from a look returns to them. The browser history only knows that there is
// a search (params.search), because the words can be private. Any other way here,
// such as the tab, shows all looks.
const states = new WeakMap()

export function list(root, app) {
  const { store, vault, drive, signal, go, params, setParams } = app
  if (!states.has(store)) states.set(store, { view: null, isNew: false, month: monthOf(today()), searching: false, filter: { text: '', liked: false } })
  const state = states.get(store), pictures = createPictures(app)
  if (!params.search) endSearch()
  // Back returns to the same place, which must exist before the looks are drawn.
  if (state.height) root.style.minHeight = state.height + 'px'
  signal.addEventListener('abort', () => { if (ready) state.height = root.offsetHeight }, { once: true })
  let ready = false, unfinished = null, remind = false, all = []
  const heading = element('h1', '\u00a0'), notes = group('stack'), empty = group('stack')
  heading.setAttribute('aria-live', 'polite') // Says the month after a change.

  // Above the tabs on a phone, also while the looks scroll by.
  const add = group('add-bar', button('Add a look', () => go('add'), 'primary i-plus'))
  const looks = createLooks({ key: cardKey, make: look => lookCard(look, pictures, () => go('look', { id: look.id, ...(state.searching ? { search: true } : {}) })) })
  const search = searchRow({ filter: state.filter, changed: showList, months: () => shownMonths(findLooks(all, state.filter)), jump: looks.jump, signal, close: () => find(false) })
  const calendar = createCalendar(app, state, { moved() { state.isNew = false; showMonth() }, add: date => go('add', { date }),
    open: (date, [look, ...more]) => more.length ? go('day', { date }) : go('look', { id: look.id }) })

  // Without a month to go to they stay in place, so that nothing jumps and the focus stays.
  const step = (count, name, icon) => {
    const node = button('', () => calendar.goTo(addMonths(state.month, count)), 'quiet step ' + icon)
    node.setAttribute('aria-label', name)
    return node
  }
  const before = step(-1, 'Previous month', 'i-back'), after = step(1, 'Next month', 'i-next'), steps = group('month-steps', before, after)
  const now = button('Back to today', () => { calendar.goTo(monthOf(today())); heading.focus({ preventScroll: true }) }, 'i-calendar')
  // The name of the month leads to all others.
  const month = button('', () => chooseMonth(shownMonths(all), signal, calendar.goTo), 'quiet month'), name = element('span'), year = element('span', '', 'year')
  month.setAttribute('aria-haspopup', 'dialog')
  const views = switcher('Show looks as', [{ value: 'calendar', text: 'Calendar', icon: 'i-calendar' }, { value: 'list', text: 'List', icon: 'i-list' }], state.view, async view => {
    state.view = view
    show()
    scrollTo(0, 0)
    await vault.setSecret(JOURNAL_VIEW, view).catch(() => {}) // Then it is only not remembered.
  })
  // A search runs through the list. The calendar comes back after it.
  const finder = button('Search', () => find(true), 'quiet i-search'), tools = group('row between tools', views.node, finder)
  function endSearch() { state.searching = false; Object.assign(state.filter, { text: '', liked: false }) }
  function find(on) {
    if (on) state.searching = true
    else endSearch()
    setParams(on ? { search: true } : {})
    search.reset()
    show()
    scrollTo(0, 0)
    if (on) search.focus()
    else (finder.hidden ? heading : finder).focus({ preventScroll: true })
  }
  const shownMonths = looks => byMonth(looks).map(([month, items]) => [month, items.length])

  function reminder() {
    const done = next => async () => {
      remind = false
      await vault.setSecret(BACKUP_REMINDER, true).catch(() => {})
      if (signal.aborted) return
      if (next) go(next)
      else { showNotes(); heading.focus({ preventScroll: true }) }
    }
    const close = button('', done(), 'quiet i-close')
    close.setAttribute('aria-label', 'Not now')
    return group('notice slim', element('p', isSafari && !isInstalled ? 'Clearing browser data or 7 days away can delete your looks.' : 'Clearing browser data deletes your looks.'),
      button('Make a backup', done('settings-backup'), 'quiet'), close)
  }
  function showNotes() {
    const open = unfinished?.look ? ['Unfinished changes', () => go('look', { id: unfinished.look })] : ['Unfinished look', () => go('add')]
    notes.replaceChildren(...[unfinished && group('notice slim', element('p', open[0]), button('Continue', open[1], 'quiet')),
      remind && reminder()].filter(Boolean))
    notes.hidden = state.searching || !notes.children.length
  }
  const invitation = () => group('empty', element('p', 'No looks yet.'))

  const isList = () => state.view === 'list' || state.searching
  function showList() {
    const found = findLooks(all, state.filter)
    heading.textContent = 'Journal'
    search.show(all)
    looks.show(found)
    empty.replaceChildren(...found.length ? [] : [all.length ? nothingFound(search.clear, state.filter) : invitation()])
    empty.hidden = !empty.children.length
  }
  // The words around the calendar.
  function showMonth() {
    const current = monthOf(today()), latest = all.length && monthOf(all[0].date)
    name.textContent = MONTHS[state.month.slice(5) - 1]
    year.textContent = ' ' + Number(state.month.slice(0, 4))
    if (shownMonths(all).length > 1) { month.append(name, year); if (month.parentNode !== heading) heading.replaceChildren(month) }
    else heading.replaceChildren(name, year)
    before.setAttribute('aria-disabled', String(!calendar.canGo(addMonths(state.month, -1))))
    after.setAttribute('aria-disabled', String(!calendar.canGo(addMonths(state.month, 1))))
    now.hidden = state.month === current
    const way = button('Go to ' + monthText(latest || current), () => { calendar.goTo(latest); heading.focus({ preventScroll: true }) }, latest < state.month ? 'i-back' : 'i-next')
    empty.replaceChildren(...all.some(look => monthOf(look.date) === state.month) ? [] : [latest ? way : invitation()])
    // The calendar opens with this month, so the way to the looks comes first.
    if (latest && state.month !== current) calendar.node.after(empty)
    else calendar.node.before(empty)
    empty.hidden = !empty.children.length
  }
  function show() {
    if (!ready) return
    const list = isList()
    all = listLooks(store.get())
    finder.hidden = !all.length
    if (!all.length) state.searching = false
    tools.hidden = state.searching
    search.node.hidden = !state.searching
    looks.node.hidden = !list
    for (const node of [steps, calendar.node]) node.hidden = list
    if (list) now.hidden = true
    views.set(state.view)
    if (state.isNew && all.length) firstLooks()
    if (list) { calendar.hide(); showList() }
    else { looks.show([]); calendar.show(all); showMonth() }
    showNotes()
  }

  // The first time this device has looks to show, it opens on the newest of them,
  // for example after a start with Google Drive. An empty month would look as
  // if nothing had arrived.
  function firstLooks() {
    state.isNew = false
    if (!all.some(look => monthOf(look.date) === state.month)) state.month = monthOf(all[0].date)
    void vault.setSecret(JOURNAL_VIEW, state.view).catch(() => {})
  }
  root.classList.add('journal')
  root.append(group('journal-side', group('month-head', heading), group('row between', journalSwitch(app, 'journal'), steps), add, notes, tools, search.node), group('journal-main', empty, calendar.node, now, looks.node))
  notes.hidden = tools.hidden = steps.hidden = search.node.hidden = now.hidden = true
  store.subscribe(show, signal)
  drive.subscribe(({ status }) => {
    if (remind && status !== 'off') { remind = false; showNotes() }
    // The cards stay, with the focus and the pictures they show.
    if (status === 'saved') { pictures.retry(); calendar.retry() }
  }, signal)
  // All of it is read before anything is drawn, so that no other view flashes up
  // and no notice pushes a day away from under a finger.
  const read = (value, otherwise = null) => value.catch(() => otherwise)
  Promise.all([state.view ?? read(vault.secret(JOURNAL_VIEW)), read(vault.hasDraft('look')), read(vault.draft('edit')), read(vault.secret(BACKUP_REMINDER), true), read(vault.secret(DRIVE_SETTINGS))])
    .then(([view, draft, edit, told, sync]) => {
      if (signal.aborted) return
      state.isNew ||= !view
      state.view = view === 'list' ? 'list' : 'calendar'
      const { looks } = store.get()
      // Changes to a look that was deleted since lead nowhere.
      unfinished = draft ? {} : edit && Object.hasOwn(looks, edit.data.look) ? { look: edit.data.look } : null
      // Said once, after a few looks, and only while this browser has the only copy.
      remind = !told && listLooks(store.get()).length >= FEW && !sync?.on && drive.state.status === 'off'
      ready = true
      show()
      root.style.minHeight = ''
    })
}
