// One look: its photos, day and note, the heart, and deleting it.
import { changeLook, deleteLook, listLooks, preference } from '../../journal/edit.mjs'
import { button, dateText, element, group, more, problem, run } from '../../ui.mjs'
import { hasValue, listStandards, ratedLooks } from '../../journal/standards.mjs'
import { OUTFIT } from '../chat/wish.mjs'
import { createPictures } from '../pictures.mjs'
import { sourceText, valueText } from '../trends/words.mjs'
import { editLook, openEdit } from './edit.mjs'
import { zoom } from './zoom.mjs'

// Said after deleting. Many people think that their own copy is gone too. A photo
// taken in Lookleaf has no other copy, so this promises none.
export const DELETED = 'Deleted. Photos outside Lookleaf are not touched.'

// Where the photo goes when it is deleted. what: 'The photo and note are'.
export function deletionText({ store, drive }, what, photos = 1) {
  const connected = !['off', 'setup'].includes(drive.state.status)
  return what + (!connected ? ' deleted for good.' : preference(store.get(), 'driveDelete') === 'trash' ?
    ' deleted on all your devices. In Google Drive, ' + (photos > 1 ? 'the photos go' : 'the photo goes') + ' to the Trash.' :
    ' deleted for good, on all your devices and in Google Drive.') + ' Backups keep their copy.'
}

export function look(root, app) {
  const { store, vault, signal, params, go, back, say, ask, guard, drive } = app
  const pictures = createPictures(app), heading = element('h1', '', 'date'), photos = group('photos'), actions = element('div', '', 'stack'), report = problem()
  // The day and the way back are in the corners of the photo.
  const leave = button('', () => back(), 'notch top i-back')
  leave.setAttribute('aria-label', 'Back')
  const number = element('span', '', 'notch big'), like = button('Favorite', () => run(like, '', report, async () => {
    const liked = !find().liked
    await store.update((journal, clock) => changeLook(journal, clock, params.id, { liked }))
  }), 'act i-heart')
  const change = button('Edit', () => edit(), 'act i-edit'), about = button('Ask AI', () => go('chat', { look: params.id }), 'act i-ask')
  const tryOn = button('Try on', () => go('chat', { look: params.id, wish: true }), 'act i-hanger'), acts = group('acts tall', like, change, about, tryOn)
  tryOn.setAttribute('aria-label', OUTFIT)
  number.setAttribute('aria-hidden', 'true') // The heading has the whole date.
  const menu = more(() => [listLooks(store.get()).length > 1 && { text: 'Compare with another look', action: compare }, { text: 'Delete', action: remove, danger: true }], { signal }), stage = group('look-stage bleed', leave, photos, number)
  const dateRow = group('row between date-row', heading, menu), side = group('stack', acts, dateRow, actions, report.node), view = group('look-page', stage, side), place = group('look-place', view)
  const find = () => listLooks(store.get()).find(item => item.id === params.id)
  let editor = null, frames = ''

  function gone() {
    const lost = editor?.unsaved()
    editor?.stop()
    guard(null)
    heading.textContent = 'This look was deleted'
    heading.className = ''
    // Words that were not saved yet are still there to copy.
    root.replaceChildren(...[heading, lost && element('p', 'Your note was not saved:', 'hint'), lost && element('p', lost, 'note'),
      button('Go to Journal', () => go('journal', {}, { replace: true }))].filter(Boolean))
  }
  function show() {
    const item = find()
    if (!item) return gone()
    heading.textContent = dateText(item.date, { dateStyle: 'full' })
    number.textContent = String(Number(item.date.slice(8)))
    like.setAttribute('aria-pressed', String(item.liked))
    // Chat asks which photo, if there are several. It does not change pictures made by AI.
    tryOn.hidden = item.photos.every(photo => photo.ai)
    if (editor) return editor.refresh(item)
    const ids = item.photos.map(photo => photo.id).join()
    if (ids !== frames) {
      stage.classList.toggle('several', item.photos.length > 1)
      view.style.setProperty('--ratio', item.photos.length === 1 ? item.photos[0].width / item.photos[0].height : 2)
      photos.replaceChildren(...item.photos.map((photo, i) => {
        const name = 'Look from ' + dateText(item.date) + (item.photos.length > 1 ? ', photo ' + (i + 1) : '')
        const open = button('', () => zoom(photo, name, pictures, signal), 'open')
        open.setAttribute('aria-label', 'Enlarge' + (item.photos.length > 1 ? ' photo ' + (i + 1) : ' photo'))
        open.append(pictures.frame(photo, name))
        return open
      }))
      frames = ids
    }
    const focused = actions.contains(document.activeElement) && document.activeElement.textContent
    actions.replaceChildren(...[item.note && element('p', item.note, 'lead note'), ratings(item.id)].filter(Boolean))
    if (focused) [...actions.querySelectorAll('button')].find(node => node.textContent === focused)?.focus({ preventScroll: true })
  }
  // Chat gets this look. Its own button opens the choice of the other one, so it
  // knows how many fit, and a lock closes it.
  async function compare() {
    await go('chat', { look: params.id })
    const chat = document.querySelector('.chat-home')
    ;[...chat?.querySelectorAll('button') ?? []].find(node => node.textContent === 'From Journal')?.click()
  }
  const remove = () => run(menu, '', report, async () => {
    const { photos } = find()
    if (!await ask({ title: 'Delete this look?', text: deletionText(app, photos.length > 1 ? 'The photos and note are' : 'The photo and note are', photos.length), confirm: 'Delete look', danger: true })) return
    stop()
    try { await store.update((journal, clock) => deleteLook(journal, clock, params.id)) }
    catch (error) { stop = store.subscribe(show, signal); throw error }
    await go('journal', params.search ? { search: true } : {}, { replace: true })
    say(DELETED)
  })
  // What Trends says about this look. It leads there.
  function ratings(id) {
    const journal = store.get(), found = listStandards(journal).flatMap(standard => {
      const row = ratedLooks(journal, standard.id).find(row => row.look === id)
      return row && hasValue(row) ? [{ standard, rating: row.rating }] : []
    })
    return found.length > 0 && group('ratings', ...found.map(({ standard, rating }) => {
      const node = button('', () => go('trend', { id: standard.id }))
      node.append(element('span', standard.name), element('strong', valueText(rating)), element('span', sourceText(rating), 'hint'))
      return node
    }))
  }

  async function edit(kept = null) {
    const item = find()
    if (!item || editor || (!kept && !await openEdit(app, item.id)) || editor || signal.aborted) return
    editor = editLook(app, { item, kept, pictures, close() {
      editor = null
      dateRow.prepend(heading)
      place.replaceChildren(view)
      frames = ''
      show()
      change.focus()
    } })
    place.replaceChildren(button('Back', () => back(), 'quiet back'), heading, editor.node)
    heading.focus({ preventScroll: true }) // The photos stay in view, without a keyboard over them.
  }

  let stop = store.subscribe(show, signal)
  drive.subscribe(({ status }) => { if (status === 'saved') pictures.retry() }, signal)
  root.append(place)
  show()
  // Changes that a lock, a refresh or a restart interrupted.
  vault.draft('edit').then(kept => { if (kept?.data.look === params.id && !signal.aborted) void edit(kept) }, () => {})
}
