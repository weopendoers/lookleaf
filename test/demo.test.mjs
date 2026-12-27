import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { sampleJournal } from '../src/demo/journal.mjs'
import { openDemo } from '../src/demo/demo.mjs'
import { PHOTOS } from '../src/demo/photos.mjs'
import { createDemoVault } from '../src/demo/vault.mjs'
import { listConversations, isWish } from '../src/journal/conversations.mjs'
import { addLook, allPhotos, changeLook, deleteLook, listLooks, today } from '../src/journal/edit.mjs'
import { validate } from '../src/journal/model.mjs'
import { hasValue, isAboutPerson, listStandards, ratedLooks } from '../src/journal/standards.mjs'
import { createStore } from '../src/journal/store.mjs'
import { findKey } from '../src/journal/keys.mjs'
import { create } from '../src/vault/vault.mjs'
import { useDatabase } from './fixtures/database.mjs'

const newPhoto = () => {
  const blob = new Blob(['Fictional photo'], { type: 'image/jpeg' })
  return { blob, id: crypto.randomUUID(), width: 3, height: 4, size: blob.size, sha256: createHash('sha256').update('Fictional photo').digest('hex') }
}

test('the sample journal is valid and complete on any day', () => {
  for (const day of ['2026-12-26T15:00', '2027-01-01T00:05', '2027-03-01T23:55', '2028-02-29T08:00']) {
    const now = +new Date(day), { journal, files, examples } = sampleJournal(now)
    validate(journal)
    const looks = listLooks(journal)
    assert.equal(looks.length, 12)
    assert.equal(new Set(looks.map(look => look.date)).size, 12)
    assert.ok(looks.every(look => look.note && look.date < today(new Date(now))))
    assert.ok(looks.some(look => look.liked) && looks.some(look => !look.liked))
    const trends = listStandards(journal)
    assert.equal(trends.length, 2)
    for (const { id, text } of trends) {
      assert.equal(ratedLooks(journal, id).filter(hasValue).length, 12)
      assert.equal(isAboutPerson(text), false)
    }
    const chats = listConversations(journal), picture = chats.find(item => item.id === examples.picture), chat = chats.find(item => item.id === examples.chat)
    assert.equal(chats.length, 2)
    assert.deepEqual(chat.messages.map(item => item.role), ['user', 'assistant'])
    assert.ok(isWish(picture.messages[0]))
    const [after] = picture.messages[1].photos
    assert.equal(after.ai, true)
    assert.equal(after.from, picture.messages[0].photos[0].id)
    assert.ok(chats.every(item => item.changed < now))
    assert.deepEqual(new Set(files.keys()), new Set([...allPhotos(journal).map(photo => photo.id), after.id]))
  }
})

test('every picture is as described, small and used', async () => {
  const names = Object.keys(PHOTOS)
  assert.equal(sampleJournal().files.size, names.length)
  for (const name of names) {
    const { file, size, sha256 } = PHOTOS[name], bytes = await readFile(new URL('../src/' + file, import.meta.url))
    assert.equal(bytes.length, size, name)
    assert.ok(size < 100_000, name)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, name)
  }
})

test('the demo offers everything that a real vault offers', async () => {
  useDatabase()
  const real = await create('Fictional rehearsal only'), { vault } = openDemo()
  assert.deepEqual(Object.keys(vault).sort(), Object.keys(real).sort())
  real.close()
})

test('changes work in the demo, touch no storage and end with it', async () => {
  globalThis.indexedDB = new Proxy({}, { get() { throw new Error('The demo used the database.') } })
  const { vault } = openDemo(), store = createStore(vault), photo = newPhoto(), { blob, ...details } = photo
  const id = await store.update((journal, clock) => addLook(journal, clock, { photos: [details] }), { photos: new Map([[photo.id, blob]]), clearDraft: 'look' })
  assert.equal(await (await vault.photo(photo.id)).text(), 'Fictional photo')
  await store.update((journal, clock) => changeLook(journal, clock, id, { liked: true }))
  assert.equal(store.get().looks[id].liked, true)
  await store.update((journal, clock) => deleteLook(journal, clock, id))
  assert.equal(await vault.photo(photo.id), null)
  await vault.saveDraft('look', { data: { note: 'Draft' } })
  assert.equal((await vault.draft('look')).data.note, 'Draft')
  await assert.rejects(vault.backup(), { code: 'DEMO' })
  assert.equal(await findKey({ vault, store }), null)
  vault.close()
  assert.equal(store.get(), null)
  await assert.rejects(vault.photo(photo.id), { code: 'CLOSED' })
  // The next demo starts afresh.
  assert.equal(listLooks(openDemo().vault.journal).length, 12)
  delete globalThis.indexedDB
})

test('a photo that does not match is refused, and so is a page instead of a picture', async t => {
  const { vault } = openDemo(), store = createStore(vault), { blob, ...photo } = newPhoto()
  await assert.rejects(store.update((journal, clock) => addLook(journal, clock, { photos: [photo] }), { photos: new Map([[photo.id, new Blob(['Other'], { type: 'image/jpeg' })]]) }), { code: 'INVALID_PHOTO' })
  assert.equal(Object.keys(store.get().looks).length, 12)
  const { journal, files } = sampleJournal(), other = createDemoVault(journal, files), [first] = files.keys()
  t.mock.method(globalThis, 'fetch', async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
  await assert.rejects(other.photo(first), { code: 'PHOTO' })
})
