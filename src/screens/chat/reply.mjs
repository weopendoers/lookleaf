// Asks OpenAI for a reply or a picture and keeps it. This goes on while the
// person looks at something else, so nothing here may use app.signal or a screen.
import { askOpenAI } from '../../ai/ask.mjs'
import { changeOutfit, createInspiration } from '../../ai/pictures.mjs'
import { moneyText } from '../../ai/models.mjs'
import { addMessage, hasMessage } from '../../journal/conversations.mjs'
import { newId, preference } from '../../journal/edit.mjs'
import { failure } from '../../journal/model.mjs'
import { countRequest } from '../settings/usage.mjs'

// What belongs to an open journal but not in it. Gone after a lock.
const open = new WeakMap() // store: {suggestions, unsaved, costs}
function kept(store) {
  if (!open.has(store)) open.set(store, { suggestions: new Map(), unsaved: new Map(), costs: new Map() })
  return open.get(store)
}
// A sentence that AI suggests to remember, until the person decides.
export const suggestion = (store, conversation) => kept(store).suggestions.get(conversation) ?? null
export const forgetSuggestion = (store, conversation) => kept(store).suggestions.delete(conversation)
// A reply or picture that arrived but could not be saved.
export const isUnsaved = (store, conversation) => kept(store).unsaved.has(conversation)
// What the last picture cost, in words, or null.
export const costNote = (store, conversation) => kept(store).costs.get(conversation) ?? null

// Never without its question, which can be taken back on another device.
const save = (store, conversation, { message, chatPhotos }) =>
  store.update((journal, clock) => addMessage(journal, clock, conversation, message), { chatPhotos })

// A refresh or closing the page would lose what is paid for, so the browser asks first.
const running = new Map() // store: how many replies are on their way
const atRisk = store => running.get(store) > 0 || [...kept(store).unsaved].some(([conversation, { message }]) => hasMessage(store.get(), conversation, message.answers))
const warn = event => { if ([...running.keys()].some(store => store.get() && atRisk(store))) event.preventDefault() }
function onTheirWay(store, change) {
  running.set(store, (running.get(store) ?? 0) + change)
  for (const each of running.keys()) if (!each.get() || !atRisk(each)) running.delete(each)
  if (running.size) addEventListener('beforeunload', warn)
  else removeEventListener('beforeunload', warn)
}
export async function saveUnsaved({ store, replies }, conversation) {
  const { unsaved } = kept(store), item = unsaved.get(conversation)
  if (!item) return
  await save(store, conversation, item)
  unsaved.delete(conversation)
  onTheirWay(store, 0)
  replies.forget(conversation)
}

// question: the ID of the message that is answered.
// request({signal, show}) resolves to what src/ai came back with. keep(result)
// makes {message, chatPhotos} of it, or null. Returns false if something is
// already on its way.
function start({ store, vault, replies }, conversation, question, what, { request, keep, after }) {
  const { suggestions, unsaved, costs } = kept(store)
  async function work({ signal, show }) {
    // Nobody can see the reply to a question that was deleted meanwhile.
    const watching = new AbortController()
    store.subscribe(() => { if (!hasMessage(store.get(), conversation, question)) replies.stop(conversation) }, watching.signal)
    let result
    try {
      const count = await countRequest(vault)
      result = await request({ signal, show })
      void count(result)
    } finally { watching.abort() }
    const item = keep(result)
    if (item) {
      item.message.answers = question
      try { await save(store, conversation, item) }
      catch (error) {
        if (['GONE', 'CLOSED'].includes(error.code)) throw error
        unsaved.set(conversation, item)
        throw failure('UNSAVED', `The ${what} is here but could not be saved, because this device has no space left. Free up space, then save it. This costs nothing.`)
      }
    }
    if (result.problem) throw result.problem
    if (result.state === 'stopped' && !item) throw failure('STOPPED', result.sent ? `You stopped this before a ${what} came. OpenAI may still charge for it.` : 'You stopped this. Nothing was sent.')
    after(result)
  }
  const started = replies.start(conversation, async tools => {
    onTheirWay(store, 1)
    try { await work(tools) } finally { onTheirWay(store, -1) }
  })
  if (started) for (const old of [suggestions, unsaved, costs]) old.delete(conversation)
  return started
}

export const startReply = (app, conversation, question, request, key) => start(app, conversation, question, 'reply', {
  request: ({ signal, show }) => askOpenAI(request, key, { signal, onText: show }),
  keep: ({ text, usage, unfinished }) => text ? { message: { role: 'assistant', text, model: usage?.model, stopped: unfinished } } : null,
  after: ({ memory }) => { if (memory) kept(app.store).suggestions.set(conversation, memory) },
})

// photo: the message photo that is changed, and copy: what copyOf made of it.
// Both null for an idea. about: what goes along from About Me, or null. The picture is kept exactly as OpenAI sent it.
export const startPicture = (app, conversation, question, { wish, photo, copy, about }, key) => start(app, conversation, question, 'picture', {
  request({ signal }) {
    if (!photo) return createInspiration({ wish, about }, key, { signal })
    const confirmed = preference(app.store.get(), 'pictureNotice') === false // see agree() in wish.mjs
    return changeOutfit({ wish, photo: copy, confirmed: { self: confirmed, adult: confirmed } }, key, { signal })
  },
  keep({ picture, usage }) {
    if (!picture) return null
    const { blob, width, height } = picture, id = newId()
    return { message: { role: 'assistant', text: '', model: usage?.model, photos: [{ id, width, height, ai: true, from: photo?.id }] }, chatPhotos: [{ conversation, id, blob }] }
  },
  after: ({ usage }) => kept(app.store).costs.set(conversation, usage ? 'This picture cost ' + moneyText(usage.cost) + '.' : 'OpenAI did not say what this picture cost.'),
})
