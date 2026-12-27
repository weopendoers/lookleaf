// Conversations with AI. Every change runs inside store.update, like those in
// edit.mjs. Nothing here knows about screens or about the AI service.
import { remove } from './edit.mjs'
import { LIMITS, failure } from './model.mjs'
import { stampTime } from './clock.mjs'

const TITLE = 60 // characters of the first question that serve as a title
const gone = () => failure('GONE', 'This conversation was deleted.')
function find(journal, id) {
  if (!Object.hasOwn(journal.conversations, id)) throw gone()
  return journal.conversations[id]
}

// Reading
export const hasConversation = (journal, id) => Boolean(journal && Object.hasOwn(journal.conversations, id))
export const hasMessage = (journal, conversation, id) => hasConversation(journal, conversation) && Object.hasOwn(journal.conversations[conversation].messages, id)
// Oldest first, in the plain form that screens and src/ai use.
export const listMessages = item => Object.entries(item.messages).map(([id, message]) => ({ id, ...message }))
  .sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1)

function shorten(text) {
  const line = text.trim().replace(/\s+/g, ' '), letters = [...line]
  if (letters.length <= TITLE) return line
  const cut = letters.slice(0, TITLE).join(''), space = cut.lastIndexOf(' ')
  return cut.slice(0, space > TITLE / 2 ? space : undefined) + '…'
}
function describe(id, item) {
  const messages = listMessages(item)
  return { id, messages, useAbout: item.useAbout.value, created: item.created,
    title: item.title.value || shorten(messages.find(message => message.role === 'user')?.text ?? '') || 'Conversation',
    changed: messages.length ? Math.max(item.created, stampTime(messages.at(-1).at)) : item.created,
    photo: messages.find(message => message.photos)?.photos[0] ?? null }
}
export const readConversation = (journal, id) => hasConversation(journal, id) ? describe(id, journal.conversations[id]) : null
// The one used last comes first.
export const listConversations = journal => Object.entries(journal.conversations).map(([id, item]) => describe(id, item))
  .sort((a, b) => b.changed - a.changed || a.id.localeCompare(b.id))

// A person's message that asks for a picture and not for a reply says so in
// "model". With a photo it asks for other clothes on it, without one for an idea.
export const WISH = 'picture'
export const isWish = message => message?.role === 'user' && message.model === WISH

// A follow-up is usually about the photos of the question before it, and AI sees
// only what goes along with the question itself. After a picture by AI that is
// the original and the picture. If the last question had no photo, neither has
// the next one: a photo that was taken out does not come back.
export function latestPhotos(messages) {
  const photos = messages.slice(Math.max(0, messages.findLastIndex(message => message.role === 'user'))).flatMap(message => message.photos ?? [])
  return [...new Map(photos.map(photo => [photo.id, photo])).values()]
}

// All photos of a person in a conversation, each once. Not the pictures by AI.
export const ownPhotos = messages => [...new Map(messages.flatMap(message => message.photos ?? []).filter(photo => !photo.ai).map(photo => [photo.id, photo])).values()]

// Changing
// start: {useAbout} with the first question, which makes the conversation. A
// deleted one never comes back this way. answers: the ID of the question that a
// reply belongs to. Without that question it is not saved.
export function addMessage(journal, clock, conversation, { id = crypto.randomUUID(), role, text, photos = [], stopped, model, answers }, start) {
  if (Object.hasOwn(journal.deleted, conversation)) throw gone()
  if (start && !hasConversation(journal, conversation)) {
    const at = clock.tick()
    journal.conversations[conversation] = { created: Date.now(), title: { value: '', at }, useAbout: { value: start.useAbout !== false, at }, messages: {} }
  }
  if (answers && !hasMessage(journal, conversation, answers)) throw gone()
  find(journal, conversation).messages[id] = { role, text, at: clock.tick(),
    ...(photos.length ? { photos: photos.map(({ id, width, height, look, ai, from }) => ({ id, width, height, ...(look ? { look } : {}), ...(ai ? { ai: true } : {}), ...(ai && from ? { from } : {}) })) } : {}),
    ...(stopped ? { stopped: true } : {}), ...(model ? { model } : {}) }
  return id
}
// An empty title brings back the one made from the first question.
export function renameConversation(journal, clock, id, title) {
  const item = find(journal, id), value = title.trim()
  if (value.length > LIMITS.title) throw failure('TOO_LONG', 'Use ' + LIMITS.title + ' characters or fewer.')
  if (value !== item.title.value) item.title = { value, at: clock.tick() }
}
export function setUseAbout(journal, clock, id, value) {
  const item = find(journal, id)
  if (value !== item.useAbout.value) item.useAbout = { value, at: clock.tick() }
}
export function deleteConversations(journal, clock, ...ids) {
  const here = ids.filter(id => hasConversation(journal, id))
  if (here.length) remove(journal, clock, ...here, ...here.flatMap(id => Object.keys(journal.conversations[id].messages)))
}
// Take back a question. Without it, a conversation that has nothing else goes too.
export function removeQuestion(journal, clock, conversation, id) {
  const { messages } = find(journal, conversation)
  if (!Object.hasOwn(messages, id)) return
  if (Object.keys(messages).length === 1) deleteConversations(journal, clock, conversation)
  else remove(journal, clock, id)
}
