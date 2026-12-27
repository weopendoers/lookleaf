import assert from 'node:assert/strict'
import test from 'node:test'
import { createClock, latestStamp } from '../src/journal/clock.mjs'
import { WISH, addMessage, deleteConversations, hasConversation, hasMessage, isWish, latestPhotos, listConversations, ownPhotos, readConversation, removeQuestion, renameConversation, setUseAbout } from '../src/journal/conversations.mjs'
import { mergeJournals } from '../src/journal/merge.mjs'
import { validate } from '../src/journal/model.mjs'
import { create, unlock } from '../src/vault/vault.mjs'
import { createStore } from '../src/journal/store.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { PASSWORD, device, newDocument, photo } from './fixtures/journal.mjs'

const uuid = () => crypto.randomUUID()
const named = ({ id, width, height }) => ({ id, width, height })
function start(text = 'Does this work for the office?', photos = [], options = {}) {
  const { journal, clock } = newDocument(), id = uuid()
  addMessage(journal, clock, id, { role: 'user', text, photos }, options)
  return { journal, clock, id }
}

test('the first question makes a conversation, and messages stay in order', () => {
  const asked = photo(), { journal, clock, id } = start('  Does this\nwork? ', [{ ...asked, look: undefined, date: '2026-05-01' }])
  addMessage(journal, clock, id, { role: 'assistant', text: 'Yes.', model: 'fictional' })
  addMessage(journal, clock, id, { role: 'user', text: 'And the shoes?' })
  validate(journal)
  const item = readConversation(journal, id)
  assert.equal(item.title, 'Does this work?')
  assert.equal(item.useAbout, true)
  assert.deepEqual(item.messages.map(message => message.text.trim()), ['Does this\nwork?', 'Yes.', 'And the shoes?'])
  // Only what the contract allows: no blob, size or date.
  assert.deepEqual(item.messages[0].photos, [named(asked)])
  assert.deepEqual(item.photo, named(asked))
  assert.deepEqual(latestPhotos(item.messages.slice(0, 2)), [named(asked)])
  assert.deepEqual(latestPhotos(item.messages), [], 'a photo that was taken out does not come back')
  assert.equal(readConversation(journal, uuid()), null)
})

test('a wish for a picture is told from a question, and a follow-up takes the original and the picture', () => {
  const own = named(photo()), other = named(photo()), { journal, clock, id } = start('Does this work?', [own, other]), first = named(photo()), second = named(photo())
  const messages = () => readConversation(journal, id).messages
  addMessage(journal, clock, id, { role: 'user', text: 'A navy suit', photos: [own], model: WISH })
  assert.deepEqual(messages().map(isWish), [false, true])
  addMessage(journal, clock, id, { role: 'assistant', text: '', model: 'fictional', photos: [{ ...first, ai: true, from: own.id }] })
  validate(journal)
  assert.deepEqual(latestPhotos(messages()), [own, { ...first, ai: true, from: own.id }])
  // An idea changes no photo.
  addMessage(journal, clock, id, { role: 'user', text: 'A summer wedding', model: WISH })
  assert.equal(isWish(messages().at(-1)), true)
  addMessage(journal, clock, id, { role: 'assistant', text: '', photos: [{ ...second, ai: true }] })
  validate(journal)
  assert.deepEqual(latestPhotos(messages()), [{ ...second, ai: true }])
  assert.equal(isWish(undefined), false)
})

test('long questions make a short title that never cuts a character in half', () => {
  const title = text => { const { journal, id } = start(text); return readConversation(journal, id).title }
  assert.equal(title('Which of these two outfits is the better one for a long summer wedding outdoors?'), 'Which of these two outfits is the better one for a long…')
  assert.equal(title('👗'.repeat(80)), '👗'.repeat(60) + '…')
})

test('a title can be changed and taken back', () => {
  const { journal, clock, id } = start()
  renameConversation(journal, clock, id, ' Office ')
  assert.equal(readConversation(journal, id).title, 'Office')
  renameConversation(journal, clock, id, ' ')
  assert.equal(readConversation(journal, id).title, 'Does this work for the office?')
  assert.throws(() => renameConversation(journal, clock, id, 'x'.repeat(201)), { code: 'TOO_LONG' })
  setUseAbout(journal, clock, id, false)
  assert.equal(readConversation(journal, id).useAbout, false)
  validate(journal)
})

test('a reply for a deleted conversation is refused and never brings it back', () => {
  const { journal, clock, id } = start()
  deleteConversations(journal, clock, id, uuid())
  const reply = { role: 'assistant', text: 'Too late.' }
  assert.throws(() => addMessage(journal, clock, id, reply), { code: 'GONE' })
  assert.throws(() => addMessage(journal, clock, id, reply, {}), { code: 'GONE' })
  assert.throws(() => addMessage(journal, clock, uuid(), reply), { code: 'GONE' })
  assert.equal(hasConversation(journal, id), false)
  assert.equal(Object.keys(journal.deleted).length, 2, 'the conversation and its message')
  validate(journal)
})

test('a reply is refused once its question was taken back', () => {
  const { journal, clock, id } = start(), reply = { role: 'assistant', text: 'Yes.' }
  addMessage(journal, clock, id, reply)
  const question = addMessage(journal, clock, id, { role: 'user', text: 'Sure?' })
  assert.equal(hasMessage(journal, id, question), true)
  removeQuestion(journal, clock, id, question)
  assert.equal(hasMessage(journal, id, question), false)
  assert.throws(() => addMessage(journal, clock, id, { ...reply, answers: question }), { code: 'GONE' })
  assert.equal(readConversation(journal, id).messages.length, 2)
  const asked = readConversation(journal, id).messages[0].id
  addMessage(journal, clock, id, { ...reply, answers: asked })
  validate(journal) // answers is not kept
})

test('deleting on one device wins over a reply saved on another', () => {
  const { journal, clock, id } = start(), other = structuredClone(journal)
  deleteConversations(journal, clock, id)
  addMessage(other, createClock(device(2), latestStamp(other)), id, { role: 'assistant', text: 'Saved elsewhere.' })
  assert.equal(hasConversation(mergeJournals(journal, other), id), false)
})

test('taking back the only question removes the conversation, a later one only itself', () => {
  const { journal, clock, id } = start(), first = readConversation(journal, id).messages[0].id
  addMessage(journal, clock, id, { role: 'assistant', text: 'Yes.' })
  const second = addMessage(journal, clock, id, { role: 'user', text: 'Sure?' })
  removeQuestion(journal, clock, id, second)
  removeQuestion(journal, clock, id, second)
  assert.equal(readConversation(journal, id).messages.length, 2)
  const only = start()
  removeQuestion(only.journal, only.clock, only.id, readConversation(only.journal, only.id).messages[0].id)
  assert.equal(hasConversation(only.journal, only.id), false)
  assert.ok(first)
})

test('the conversation used last comes first', () => {
  const { journal, clock, id } = start('First'), second = uuid()
  addMessage(journal, clock, second, { role: 'user', text: 'Second' }, {})
  // Stamps go forward even within one millisecond, but the list sorts by time.
  const later = createClock(device(1), latestStamp(journal), () => Date.now() + 5000)
  addMessage(journal, later, id, { role: 'user', text: 'Again' })
  assert.deepEqual(listConversations(journal).map(item => item.title), ['First', 'Second'])
})

test('photos that were only asked about are saved with the question and go with the conversation', async () => {
  useDatabase()
  const vault = await create(PASSWORD), store = createStore(vault), id = uuid(), asked = photo()
  await store.update((journal, clock) => addMessage(journal, clock, id, { role: 'user', text: 'Shoes?', photos: [asked] }, {}),
    { chatPhotos: [{ conversation: id, id: asked.id, blob: asked.blob }] })
  vault.close()
  const again = await unlock(PASSWORD), next = createStore(again)
  assert.equal((await again.chatPhoto(id, asked.id)).size, asked.size)
  await next.update((journal, clock) => deleteConversations(journal, clock, id))
  assert.equal(await again.chatPhoto(id, asked.id), null)
  again.close()
})

test('the own photos of a conversation come once each, without pictures by AI', () => {
  const photos = messages => ownPhotos(messages).map(({ id }) => id)
  assert.deepEqual(photos([{ photos: [{ id: 'a' }] }, { photos: [{ id: 'made', ai: true }] }, {}, { photos: [{ id: 'a' }, { id: 'b' }] }]), ['a', 'b'])
  assert.deepEqual(photos([]), [])
})
