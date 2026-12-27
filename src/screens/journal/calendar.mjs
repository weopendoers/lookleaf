// A month of looks. Each day is a button: it opens its look, or adds one.
import { AI_LABEL } from '../../ai/pictures.mjs'
import { today } from '../../journal/edit.mjs'
import { element, group } from '../../ui.mjs'
import { createPictures } from '../pictures.mjs'
import { DAY_NAMES, addDays, addMonths, coverOf, firstWeekday, fullDate, monthOf, sameDay, weekOrder, weekday, weeksOf } from './month.mjs'

const FIRST = '1900-01', EDGE = 24, FAR = 56 // of a swipe, in pixels

// state.month is the month on screen. The caller keeps it. moved() runs after
// the person went to another one. looks: newest first.
export function createCalendar(app, state, { open, add, moved }) {
  const { signal } = app, first = firstWeekday(navigator.language)
  const node = group('calendar bleed'), cells = new Map() // date: {key, cell}
  let days = new Map(), last = '', drawn = '', active = '', scope, pictures

  const names = group('week names', ...weekOrder(first).map(day => {
    const name = element('span', DAY_NAMES[day][0])
    name.setAttribute('role', 'columnheader')
    name.setAttribute('aria-label', DAY_NAMES[day])
    return name
  }))
  names.setAttribute('role', 'row')
  node.setAttribute('role', 'grid')

  function makeDay(date, looks, now) {
    const cell = element('button', '', 'day'), cover = coverOf(looks), photo = cover?.photos[0], number = group('notch', element('span', String(Number(date.slice(8)))))
    cell.type = 'button'
    cell.dataset.date = date
    if (date === now) cell.setAttribute('aria-current', 'date')
    if (looks.length) {
      const liked = looks.some(look => look.liked)
      if (liked) number.append(element('span', '', 'i-heart on'))
      if (looks.length > 1) number.append(element('span', '+' + (looks.length - 1), 'more-looks'))
      cell.append(photo ? pictures.frame(photo, '', { small: true }) : group('picture'), number)
      // The icon shows only while there is no photo on this device.
      cell.firstChild.classList.add('i-camera')
      cell.setAttribute('aria-label', [fullDate(date), looks.length === 1 ? '1 look' : looks.length + ' looks', liked && 'Favorite', photo?.ai && AI_LABEL, cover.note.slice(0, 100)].filter(Boolean).join('. '))
      cell.addEventListener('click', () => open(date, looks))
    } else {
      cell.append(number)
      const later = date > now
      if (!later) cell.classList.add('i-plus')
      cell.setAttribute('aria-label', fullDate(date) + (later ? '' : date === now ? '. Today. Add a look' : '. Add a look'))
      if (later) cell.setAttribute('aria-disabled', 'true')
      else cell.addEventListener('click', () => add(date))
    }
    return cell
  }
  function draw() {
    const now = today(), focused = node.contains(document.activeElement)
    if (drawn !== state.month) {
      // The photos of the other month are let go.
      scope?.abort()
      scope = new AbortController()
      pictures = createPictures({ ...app, signal: AbortSignal.any([signal, scope.signal]) })
      cells.clear()
      drawn = state.month
    }
    const weeks = weeksOf(state.month, first)
    if (monthOf(active) !== state.month) active = ''
    active ||= monthOf(now) === state.month ? now : weeks.flat().find(date => days.has(date)) ?? state.month + '-01'
    node.setAttribute('aria-label', 'Calendar')
    node.classList.toggle('blank', ![...days.keys()].some(date => monthOf(date) === state.month))
    node.replaceChildren(names, ...weeks.map(week => {
      const row = group('week', ...week.map(date => {
        const place = group('')
        place.setAttribute('role', 'gridcell')
        if (!date) return place
        const looks = days.get(date) ?? [], key = JSON.stringify([date === now, date > now, looks.map(look => [look.id, look.liked, look.note, look.photos.map(photo => photo.id)])])
        if (cells.get(date)?.key !== key) cells.set(date, { key, cell: makeDay(date, looks, now) })
        const { cell } = cells.get(date)
        cell.tabIndex = date === active ? 0 : -1
        place.append(cell)
        return place
      }))
      row.setAttribute('role', 'row')
      return row
    }))
    if (focused) focus()
  }
  const focus = () => cells.get(active)?.cell.focus({ preventScroll: true })
  const canGo = month => month >= FIRST && month <= last
  function goTo(month, date = '') {
    if (!canGo(month)) return false
    state.month = month
    active = date
    draw()
    moved()
    return true
  }

  node.addEventListener('focusin', event => {
    const { date } = event.target.dataset
    if (!date || date === active) return
    if (cells.has(active)) cells.get(active).cell.tabIndex = -1
    active = date
    event.target.tabIndex = 0
  })
  node.addEventListener('keydown', event => {
    const { date } = event.target.dataset
    if (!date || event.altKey || event.ctrlKey || event.metaKey) return
    const at = (weekday(date) - first + 7) % 7
    const next = { ArrowLeft: () => addDays(date, -1), ArrowRight: () => addDays(date, 1), ArrowUp: () => addDays(date, -7), ArrowDown: () => addDays(date, 7),
      Home: () => addDays(date, -at), End: () => addDays(date, 6 - at), PageUp: () => sameDay(date, event.shiftKey ? -12 : -1), PageDown: () => sameDay(date, event.shiftKey ? 12 : 1) }[event.key]?.()
    if (!next) return
    event.preventDefault()
    if (monthOf(next) !== state.month && !goTo(monthOf(next), next)) return
    active = next
    for (const { cell } of cells.values()) cell.tabIndex = cell.dataset.date === active ? 0 : -1
    cells.get(active)?.cell.focus() // Now it may scroll.
  })

  // A swipe with one finger. Not from the edge of the screen, where the phone
  // goes back, and not while the page is zoomed in.
  let start = null, swiped = 0
  node.addEventListener('touchstart', ({ touches }) => {
    const [{ clientX: x, clientY: y }] = touches
    start = touches.length === 1 && x > EDGE && x < innerWidth - EDGE && (visualViewport?.scale ?? 1) < 1.05 ? { x, y } : null
  }, { passive: true })
  node.addEventListener('touchend', ({ changedTouches: [touch] }) => {
    if (!start) return
    const x = touch.clientX - start.x, y = touch.clientY - start.y
    start = null
    if (Math.abs(x) < FAR || Math.abs(x) < 2 * Math.abs(y)) return
    swiped = Date.now()
    goTo(addMonths(state.month, x < 0 ? 1 : -1))
  }, { passive: true })
  node.addEventListener('touchcancel', () => { start = null }, { passive: true })
  // The end of a swipe is no tap.
  node.addEventListener('click', event => { if (Date.now() - swiped < 400) { event.stopPropagation(); event.preventDefault() } }, { capture: true })

  // Another day begins while the calendar is open, or while the phone sleeps.
  let day = today(), timer
  function watchDay() {
    clearTimeout(timer)
    if (signal.aborted) return
    if (day !== (day = today()) && drawn) { update(); moved() }
    const now = new Date()
    timer = setTimeout(watchDay, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now + 1000)
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) watchDay() }, { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  watchDay()

  function update() {
    const now = monthOf(today()), latest = [...days.keys()].reduce((a, b) => a > b ? a : b, '')
    last = monthOf(latest) > now ? monthOf(latest) : now
    draw()
  }
  return { node, goTo, canGo,
    show(looks) { days = Map.groupBy(looks, look => look.date); update() },
    // Nothing stays in memory while the list is shown.
    hide() { scope?.abort(); drawn = ''; cells.clear(); node.replaceChildren() },
    retry() { pictures?.retry() } }
}
