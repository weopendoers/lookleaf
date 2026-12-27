// Unfinished work and chat photos. Both stay on this device.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { addLook, listLooks } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, erase, openCopy, unlock, unlockAfterReload } from '../src/vault/vault.mjs'
import { NEXT_PASSWORD, PASSWORD, blobs, bytesOf, photo } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { duringEncryption } from './fixtures/pause.mjs'

let storage
beforeEach(() => { storage = useDatabase() })
const rows = name => storage.rows('lookleaf-vault', name)
const chatId = crypto.randomUUID()
const ask = (...photos) => (journal, clock) => {
  journal.conversations[chatId] ??= { created: 1, title: { value: '', at: clock.tick() }, useAbout: { value: false, at: clock.tick() }, messages: {} }
  const id = crypto.randomUUID()
  journal.conversations[chatId].messages[id] = { role: 'user', text: 'Fictional question', at: clock.tick(), ...(photos.length ? { photos: photos.map(({ id, width, height }) => ({ id, width, height })) } : {}) }
  return id
}
const asked = (...photos) => photos.map(({ id, blob }) => ({ conversation: chatId, id, blob }))

test('one draft per kind survives a lock, a refresh and a new password, with its photos', async () => {
  const vault = await create(PASSWORD), look = photo('Fictional look draft'), first = photo(), second = photo()
  assert.equal(await vault.draft('look'), null)
  await vault.saveDraft('look', { data: { note: 'Fictional half a note', date: '2026-05-01' }, photos: [look] })
  await vault.saveDraft('chat', { data: { text: 'Fictional half a question' }, photos: [first, second] })
  await vault.saveDraft('memory', { data: { text: 'Fictional half a memory' } })
  // Changing the words does not write the photo again.
  const before = rows('photos').size
  await vault.saveDraft('look', { data: { note: 'Fictional whole note', date: '2026-05-01' }, photos: [look] })
  assert.equal(rows('photos').size, before)
  await vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD })
  const pass = vault.reloadPass
  vault.close()
  for (const open of [() => unlock(NEXT_PASSWORD), () => unlockAfterReload(pass)]) {
    const again = await open(), draft = await again.draft('look')
    assert.equal(draft.data.note, 'Fictional whole note')
    assert.equal((await again.draft('memory')).data.text, 'Fictional half a memory')
    assert.ok(draft.saved > 0)
    assert.deepEqual([draft.photos[0].id, draft.photos[0].sha256], [look.id, look.sha256])
    assert.deepEqual(await bytesOf(draft.photos[0].blob), await bytesOf(look.blob))
    assert.deepEqual((await again.draft('chat')).photos.map(item => item.id), [first.id, second.id])
    again.close()
  }
  for (const row of [...rows('state').values(), ...rows('photos').values()]) {
    assert.ok(!(await bytesOf(row instanceof Blob ? row : row.sealed ?? row.manifest)).includes('Fictional'))
  }
})

test('a draft is not in a backup or a Drive file, and removing it removes its photos', async () => {
  const vault = await create(PASSWORD), item = photo()
  await vault.saveDraft('look', { data: { note: 'Fictional' }, photos: [item] })
  const { blob, photos, absent } = await vault.backup()
  assert.deepEqual([photos, absent], [0, 0])
  for (const file of [blob, (await vault.driveFile()).blob]) {
    // A file with anything after its journal and listed photos does not open.
    const copy = await openCopy(file, PASSWORD)
    assert.deepEqual([copy.journal, copy.photos.size], [vault.journal, 0])
  }
  assert.equal((await vault.storedPhotos()).size, 0)
  await vault.saveDraft('look', { data: { note: 'Fictional' } })
  assert.equal(rows('photos').size, 0, 'a photo taken out of the draft is deleted')
  await vault.saveDraft('look', { data: {}, photos: [item] })
  await vault.removeDraft('look')
  assert.equal(await vault.draft('look'), null)
  assert.deepEqual([rows('photos').size, [...rows('state').keys()]], [0, ['header']])
  await vault.saveDraft('look', { data: {}, photos: [item] })
  await erase()
  assert.deepEqual([rows('photos').size, rows('state').size], [0, 0])
})

test('a finished draft goes in the same step that saves the look', async () => {
  const vault = await create(PASSWORD), store = createStore(vault), item = photo()
  await vault.saveDraft('look', { data: { note: 'Fictional' }, photos: [item] })
  const save = () => store.update((journal, clock) => addLook(journal, clock, { note: 'Fictional', photos: [item] }), { ...blobs(item), clearDraft: 'look' })
  storage.failNextPut = true
  await assert.rejects(save(), { code: 'FULL' })
  assert.equal((await vault.draft('look')).photos.length, 1, 'the draft stays if saving fails')
  await store.update(() => {}, undefined)
  assert.ok(await vault.draft('look'), 'another save leaves it alone')
  await save()
  assert.equal(await vault.draft('look'), null)
  assert.deepEqual([listLooks(vault.journal).length, rows('photos').size], [1, 1])
})

test('drafts and chat photos move along when journals are combined', async () => {
  const theirs = await create(PASSWORD), { blob } = await theirs.driveFile()
  storage = useDatabase()
  const vault = await create(PASSWORD), store = createStore(vault), item = photo(), question = photo()
  await store.update(ask(question), { chatPhotos: asked(question) })
  await vault.saveDraft('chat', { data: { text: 'Fictional' } })
  const copy = await openCopy(blob, PASSWORD)
  // The person keeps typing while photos are copied.
  duringEncryption('chat-photo/' + copy.journalId, () => vault.saveDraft('look', { data: { note: 'Fictional late' }, photos: [item] }))
  const joined = await vault.joinWith(copy)
  assert.equal((await joined.draft('look')).data.note, 'Fictional late')
  assert.deepEqual(await bytesOf((await joined.draft('look')).photos[0].blob), await bytesOf(item.blob))
  assert.equal((await joined.draft('chat')).data.text, 'Fictional')
  assert.deepEqual(await bytesOf(await joined.chatPhoto(chatId, question.id)), await bytesOf(question.blob))
  assert.equal(rows('photos').size, 2)
})

test('words typed while journals are combined are kept', async () => {
  const theirs = await create(PASSWORD), { blob } = await theirs.driveFile()
  storage = useDatabase()
  const vault = await create(PASSWORD), copy = await openCopy(blob, PASSWORD)
  await vault.saveDraft('chat', { data: { text: 'Fictional early' } })
  // Only a text changes, after it was already copied. No photo gives it away.
  const typed = duringEncryption('draft/' + copy.journalId + '/chat', () => vault.saveDraft('chat', { data: { text: 'Fictional late' } }))
  const joined = await vault.joinWith(copy)
  assert.ok(typed())
  assert.equal((await joined.draft('chat')).data.text, 'Fictional late')
})

test('chat photos are saved together with their message, or neither is', async () => {
  const vault = await create(PASSWORD), store = createStore(vault), item = photo()
  storage.failNextPut = true
  await assert.rejects(store.update(ask(item), { chatPhotos: asked(item) }), { code: 'FULL' })
  assert.deepEqual([vault.journal.conversations, rows('photos').size], [{}, 0])
  await assert.rejects(store.update(ask(), { chatPhotos: asked(item) }), { code: 'INVALID_PHOTO' })
  await vault.saveDraft('chat', { data: { text: 'Fictional question' }, photos: [item] })
  await store.update(ask(item), { chatPhotos: asked(item), clearDraft: 'chat' })
  assert.deepEqual(await bytesOf(await vault.chatPhoto(chatId, item.id)), await bytesOf(item.blob))
  assert.equal(await vault.draft('chat'), null)
  // The other tab knows both at once.
  const other = await unlock(PASSWORD)
  assert.ok(await other.chatPhoto(chatId, item.id))
})
