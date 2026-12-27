// Chat, the first screen: ask something new. Past chats are one tap away.
import { deleteConversations, listConversations } from '../../journal/conversations.mjs'
import { listLooks, preference } from '../../journal/edit.mjs'
import { button, element, group, problem, run } from '../../ui.mjs'
import { createPictures } from '../pictures.mjs'
import { createComposer } from './composer.mjs'
import { watchKeyboard } from './keyboard.mjs'
import { unfinishedPlaces } from './unfinished.mjs'

const keptAll = new WeakMap() // store: how many conversations the person decided to keep

export function home(root, app) {
  const { store, replies, signal, go, params, setParams } = app
  const limit = group(''), pictures = createPictures(app), report = problem()
  const composer = createComposer(app, { pictures, sent: id => go('conversation', { id }),
    // The look must not come back with a refresh or Back.
    arrived() { if (params.look) setParams({}) } })
  const past = button('Past chats', () => go('chats'), 'quiet i-past'), top = group('chat-bar', past)
  let unfinished = 0

  const names = ([first, second, ...more]) => '“' + first.title + '”' + (more.length ? ', “' + second.title + '” and ' + more.length + ' more' : ' and “' + second.title + '”')
  // Keeping the latest ones is a promise to ask, never to delete.
  function limitNotice(items) {
    const max = preference(store.get(), 'chatLimit'), old = items.slice(max).filter(item => !replies.get(item.id)?.running)
    if (items.length <= max) keptAll.delete(store)
    if (items.length <= max || !old.length || keptAll.get(store) >= items.length) return limit.replaceChildren()
    const one = old.length === 1, many = 'the ' + old.length + ' oldest conversations'
    const remove = button('Delete', () => run(remove, 'Deleting…', report, async () => {
      await store.update((journal, clock) => deleteConversations(journal, clock, ...old.map(item => item.id)))
      root.querySelector('h1').focus({ preventScroll: true })
    }), 'danger')
    limit.replaceChildren(group('notice stack', element('p', 'Delete ' + (one ? 'the oldest conversation, “' + old[0].title + '”' : many + ', ' + names(old)) + '? You chose to keep ' + max + '. Photos in your Journal stay.'), report.node,
      group('row', remove, button('Keep', () => { keptAll.set(store, items.length); limit.replaceChildren(); root.querySelector('h1').focus({ preventScroll: true }) }))))
  }
  function show() {
    if (!store.get()) return
    const items = listConversations(store.get())
    limitNotice(items)
    top.hidden = !items.length
    // A dot says it to the eye.
    const state = items.some(item => replies.get(item.id)?.running) ? ', one in progress' : unfinished ? ', ' + unfinished + ' unfinished' : ''
    past.classList.toggle('waiting', Boolean(state))
    past.setAttribute('aria-label', 'Past chats' + state)
  }
  // A look from the Journal starts a question here, or a wish with params.wish.
  async function takeIn() {
    const look = params.look && listLooks(store.get()).find(item => item.id === params.look)
    await composer.ready
    unfinished = [...await unfinishedPlaces(app).catch(() => [])].filter(Boolean).length
    if (signal.aborted) return
    show()
    try {
      if (look) composer.add(look.photos.map(photo => ({ ...photo, look: look.id })), { arriving: true })
      if (look && params.wish) composer.tryOn(look.photos)
    } catch (error) { if (!signal.aborted) composer.report.show(error) }
  }

  root.classList.add('chat-home')
  root.append(top, element('h1', 'What are you wearing today?'), limit, composer.node)
  watchKeyboard(signal)
  store.subscribe(show, signal)
  // Only a start or an end changes something here, not every word of a reply.
  let running = ''
  replies.subscribe(() => {
    const now = listConversations(store.get()).filter(item => replies.get(item.id)?.running).map(item => item.id).join()
    if (now !== running) { running = now; show() }
  }, signal)
  show()
  void takeIn()
}
