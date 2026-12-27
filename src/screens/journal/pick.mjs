// Choosing earlier looks, for example to ask about them. It opens on top of the
// screen that needs them, so nothing there is lost.
import { listLooks } from '../../journal/edit.mjs'
import { button, element, group } from '../../ui.mjs'
import { createPictures } from '../pictures.mjs'
import { cardKey, createLooks, lookCard, nothingFound, searchRow, sheet } from './browse.mjs'
import { byMonth, findLooks } from './find.mjs'

// Resolves to photos in the order they were chosen, at most max:
// [{look, date, id, width, height, size, sha256, added, ai?}]. Read a photo with
// vault.photo(id). Empty if the person changed their mind.
export function pickLooks({ store, vault, signal }, { max = 1 } = {}) {
  return new Promise(resolve => {
    if (signal.aborted || max < 1) return resolve([])
    const scope = new AbortController(), own = AbortSignal.any([signal, scope.signal])
    const node = sheet('Choose looks', 'pick', signal), pictures = createPictures({ store, vault, signal: own })
    const filter = { text: '', liked: false }, chosen = new Map(), status = element('p', '', 'hint')
    const heading = element('h2', 'Choose ' + (max === 1 ? 'a look' : 'looks')), body = group('stack'), empty = group('stack')
    let result = []
    status.setAttribute('role', 'status')
    const done = button('Add', () => { result = [...chosen.values()]; node.close() }, 'primary')

    // One card per photo, because a look can have several.
    const photos = () => listLooks(store.get()).flatMap(look => look.photos.map((photo, i) => ({
      ...look, id: photo.id, look: look.id, photos: [photo], part: look.photos.length > 1 ? i + 1 : 0 })))
    function mark(card, id) {
      const on = chosen.has(id)
      card.setAttribute('aria-pressed', String(on))
      card.disabled = !on && max > 1 && chosen.size >= max
    }
    function refresh() {
      for (const [id, card] of cards) mark(card, id)
      done.disabled = !chosen.size
      done.textContent = chosen.size > 1 ? 'Add ' + chosen.size : 'Add'
      status.textContent = max === 1 ? '' : chosen.size >= max ? 'That is all ' + max + ' that fit.' : 'Up to ' + max + '.'
    }
    const cards = new Map(), looks = createLooks({ key: cardKey, make(item) {
      const card = lookCard(item, pictures, () => {
        if (chosen.has(item.id)) chosen.delete(item.id)
        else {
          if (max === 1) chosen.clear()
          const [photo] = item.photos
          chosen.set(item.id, { ...photo, look: item.look, date: item.date })
        }
        refresh()
      })
      if (item.part) card.setAttribute('aria-label', card.getAttribute('aria-label') + '. Photo ' + item.part)
      cards.set(item.id, card)
      return card
    } })
    const search = searchRow({ filter, changed: show, months: () => byMonth(findLooks(photos(), filter)).map(([month, items]) => [month, items.length]), jump: looks.jump, signal: own })
    function show() {
      const all = photos(), found = findLooks(all, filter), here = new Set(all.map(item => item.id))
      for (const id of chosen.keys()) if (!here.has(id)) chosen.delete(id) // Deleted meanwhile.
      for (const id of cards.keys()) if (!here.has(id)) cards.delete(id)
      search.show(all)
      looks.show(found)
      empty.replaceChildren(...found.length ? [] : [all.length ? nothingFound(search.clear, filter) : element('p', 'You have no saved looks yet.')])
      refresh()
    }
    node.addEventListener('close', () => { scope.abort(); resolve(signal.aborted ? [] : result) }, { once: true })
    store.subscribe(show, own)
    body.append(search.node, empty, looks.node)
    node.append(heading, body, group('row bottom', done, button('Cancel', () => node.close()), status))
    show()
    document.body.append(node)
    node.showModal()
  })
}
