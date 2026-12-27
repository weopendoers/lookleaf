// Past chats, opened from the first screen.
import { isWish, listConversations } from '../../journal/conversations.mjs'
import { today } from '../../journal/edit.mjs'
import { button, dateText, element, group } from '../../ui.mjs'
import { createPictures } from '../pictures.mjs'
import { newChat } from './new-chat.mjs'
import { unfinishedPlaces } from './unfinished.mjs'

const FEW = 10
const dayText = time => { const day = today(new Date(time)); return day === today() ? 'Today' : dateText(day) }

export function chats(root, app) {
  const { store, replies, signal, go } = app, list = group('stack')
  let every = false, scope, waiting = new Set() // conversations with an unfinished question
  function row(item, thumbs) {
    const last = item.messages.at(-1), state = replies.get(item.id)?.running ? (isWish(last) ? 'Making a picture…' : 'Writing a reply…') : waiting.has(item.id) ? 'Unfinished question' : dayText(item.changed)
    const node = button('', () => go('conversation', { id: item.id }), 'i-next')
    node.dataset.conversation = item.id
    node.append(item.photo ? thumbs.frame({ ...item.photo, conversation: item.id }, '', { small: true }) : group('picture none'), group('', element('strong', item.title), element('span', state, 'hint')))
    return node
  }
  function show() {
    if (!store.get()) return
    scope?.abort()
    scope = new AbortController()
    const items = listConversations(store.get()), focused = document.activeElement?.dataset?.conversation
    if (!items.length) return list.replaceChildren(group('empty', element('p', 'No chats yet.'), button('Ask something', () => go('chat'), 'primary')))
    const thumbs = createPictures({ ...app, signal: AbortSignal.any([signal, scope.signal]) })
    list.replaceChildren(group('chats', ...items.slice(0, every ? undefined : FEW).map(item => row(item, thumbs))),
      ...(!every && items.length > FEW ? [button('Show all ' + items.length, () => { every = true; show(); list.querySelectorAll('.chats button')[FEW]?.focus() })] : []))
    if (focused) list.querySelector('[data-conversation="' + focused + '"]')?.focus({ preventScroll: true })
  }
  root.classList.add('past-chats')
  root.append(group('chat-bar', newChat(go)), element('h1', 'Past chats'), list)
  store.subscribe(show, signal)
  // Only a start or an end changes the list, not every word of a reply.
  let running = ''
  replies.subscribe(() => {
    const now = listConversations(store.get()).filter(item => replies.get(item.id)?.running).map(item => item.id).join()
    if (now !== running) { running = now; show() }
  }, signal)
  show()
  unfinishedPlaces(app).then(places => { waiting = places; if (places.size && !signal.aborted) show() }, () => {})
}
