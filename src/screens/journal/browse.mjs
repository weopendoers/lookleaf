// Shared by the Journal and by choosing earlier looks: the search row and the
// photos by month.
import { AI_LABEL } from '../../ai/pictures.mjs'
import { button, element, group, input } from '../../ui.mjs'
import { MONTHS, byMonth, monthText } from './find.mjs'

// Choosing a look needs no search with fewer than this.
const MANY = 6

// A question or a view on top of the screen. Back and Escape close it.
export function sheet(label, className, signal) {
  const node = element('dialog', '', className)
  node.setAttribute('aria-label', label)
  node.addEventListener('close', () => node.remove())
  signal.addEventListener('abort', () => node.close(), { once: true })
  return node
}

// filter: {text, liked}. The caller keeps it. changed() runs after each change.
// months() are those to choose from, and jump(month) goes there. With close()
// the row can be closed.
export function searchRow({ filter, changed, months, jump, signal, close }) {
  const search = input('search', { value: filter.text, placeholder: 'Search notes and dates', maxLength: 200, enterKeyHint: 'search' })
  search.setAttribute('aria-label', 'Search notes and dates')
  const liked = button('Favorites', () => { filter.liked = !filter.liked; mark(); changed() }, 'i-heart')
  const choose = button('Months', () => chooseMonth(months(), signal, jump), 'i-calendar')
  const mark = () => liked.setAttribute('aria-pressed', String(filter.liked))
  search.addEventListener('input', () => { filter.text = search.value; changed() })
  mark()
  const node = group('search', search), more = group('row', liked, choose)
  if (close) {
    const leave = button('', close, 'quiet i-close')
    leave.setAttribute('aria-label', 'Close search')
    node.append(leave)
  }
  node.append(more)
  const reset = () => { search.value = filter.text; mark() }
  return { node, reset, focus: () => search.focus(),
    show(all) {
      const few = !close && all.length < MANY && !filter.text.trim()
      search.hidden = few
      liked.hidden = !filter.liked && !all.some(look => look.liked)
      choose.hidden = few || months().length < 2
      more.hidden = liked.hidden && choose.hidden
      if (!close) node.hidden = few && more.hidden
    },
    clear() { filter.text = ''; filter.liked = false; reset(); changed(); (search.hidden ? liked : search).focus() } }
}

// months: [[month, how many looks]]. jump(month) goes there.
export function chooseMonth(months, signal, jump) {
  const node = sheet('Go to a month', 'months', signal)
  const years = Map.groupBy(months, ([month]) => month.slice(0, 4))
  node.append(group('row between', element('h2', 'Go to a month'), button('Close', () => node.close(), 'quiet')),
    ...[...years].map(([year, items]) => {
      const part = group('stack', element('h3', String(Number(year))), group('month-list', ...items.map(([month, count]) => {
        const go = button(MONTHS[month.slice(5) - 1].slice(0, 3), () => { node.close(); jump(month) })
        go.setAttribute('aria-label', monthText(month) + ', ' + count + (count === 1 ? ' look' : ' looks'))
        go.append(element('span', String(count), 'hint'))
        return go
      })))
      return part
    }))
  document.body.append(node)
  node.showModal()
}

// Draws looks by month. Cards that did not change stay, with their photos and
// the focus. make(look) returns a button, and key(look) all that it shows.
// titles: false for a screen that says the day already.
export function createLooks({ make, key, titles = true }) {
  const node = group('by-month')
  const cards = new Map() // also of looks that a search hides right now
  return { node,
    show(looks) {
      const focused = document.activeElement
      for (const look of looks) {
        const text = key(look)
        if (cards.get(look.id)?.text !== text) cards.set(look.id, { text, card: make(look) })
      }
      node.replaceChildren(...byMonth(looks).map(([month, items]) => {
        const section = element('section'), title = element('h2', monthText(month))
        section.dataset.month = month
        title.tabIndex = -1
        section.append(...(titles ? [title] : []), group('looks', ...items.map(look => cards.get(look.id).card)))
        return section
      }))
      if (node.contains(focused)) focused.focus({ preventScroll: true })
    },
    jump(month) {
      const title = node.querySelector('[data-month="' + month + '"] h2')
      title?.scrollIntoView({ block: 'start' })
      title?.focus({ preventScroll: true })
    } }
}

// A search does not know what is in the photos, so say where it looked.
export function nothingFound(clear, { text, liked }) {
  return group('empty', element('p', text.trim() && !liked ? 'No notes or dates match.' : 'No looks match.'), button('Show all looks', clear))
}

// The photo with its day, a line of the note and how many photos there are. The
// month and year are in the heading.
export function lookCard(look, pictures, action) {
  const card = button('', action, 'look'), [year, month, day] = look.date.split('-').map(Number)
  const [photo] = look.photos, many = look.photos.length > 1 && look.photos.length + ' photos'
  card.append(photo ? pictures.frame(photo, '', { small: true }) : group('picture'))
  const number = element('span', '', 'notch')
  number.append(element('span', String(day)))
  card.firstChild.append(number)
  // On a picture by AI its mark has the corner at the top, so the heart joins the day.
  if (look.liked) photo?.ai ? number.append(element('span', '', 'i-heart on')) : card.firstChild.append(element('span', '', 'notch top end i-heart on'))
  if (look.note || many) card.append(element('span', [look.note, many].filter(Boolean).join(' · '), 'excerpt'))
  card.setAttribute('aria-label', [MONTHS[month - 1].slice(0, 3) + ' ' + day + ', ' + year + (look.liked ? ' · Favorite' : ''), many,
    photo?.ai && AI_LABEL, look.note.length > 100 ? look.note.slice(0, 99) + '…' : look.note].filter(Boolean).join('. '))
  return card
}
export const cardKey = look => JSON.stringify([look.date, look.liked, look.note, look.photos.map(photo => photo.id)])
