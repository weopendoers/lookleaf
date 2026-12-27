// Two things happening to one journal at the same moment.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { addLook, allPhotos, changeLook, listLooks } from '../src/journal/edit.mjs'
import { canonical } from '../src/journal/model.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, openCopy, unlock } from '../src/vault/vault.mjs'
import { NEXT_PASSWORD, PASSWORD, blobs, bytesOf, photo } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { duringEncryption } from './fixtures/pause.mjs'

let storage
beforeEach(() => { storage = useDatabase() })
const add = (store, picture, note = 'Fictional look') => store.update((journal, clock) => addLook(journal, clock, { note, photos: [picture] }), blobs(picture))
async function journal(...pictures) {
  const vault = await create(PASSWORD), store = createStore(vault)
  for (const picture of pictures) await add(store, picture)
  return { vault, store }
}
const notes = value => listLooks(value).map(look => look.note).sort()

test('a look saved while the password changes is kept, and so is the new password', async () => {
  const { vault, store } = await journal(photo()), late = photo()
  const used = duringEncryption('journal/', () => add(store, late, 'Saved meanwhile'))
  await vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD })
  assert.ok(used())
  store.changed('here')
  assert.deepEqual(notes(vault.journal), ['Fictional look', 'Saved meanwhile'])
  await assert.rejects(unlock(PASSWORD), { code: 'AUTH' })
  const again = await unlock(NEXT_PASSWORD)
  assert.deepEqual(notes(again.journal), ['Fictional look', 'Saved meanwhile'])
  assert.deepEqual(await bytesOf(await again.photo(late.id)), await bytesOf(late.blob))
})

test('a password change that ends while a look is being saved is kept', async () => {
  const { vault, store } = await journal()
  let changed
  // The look is being encrypted. The password change starts and ends first.
  const used = duringEncryption('photo/', () => changed = vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD }))
  await add(store, photo())
  await changed
  assert.ok(used())
  assert.deepEqual(notes((await unlock(NEXT_PASSWORD)).journal), ['Fictional look'])
})

test('a password change in another tab at the same moment is not overwritten', async () => {
  const { vault } = await journal(), other = await unlock(PASSWORD)
  const used = duringEncryption('journal/', () => other.changePassword({ password: PASSWORD, next: 'Fictional words from tab two' }))
  await assert.rejects(vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD }), { code: 'PASSWORD' })
  assert.ok(used())
  assert.ok(await unlock('Fictional words from tab two'))
})

for (const where of ['the same tab', 'another tab']) test('a look saved in ' + where + ' while journals are combined is part of the result', async () => {
  const theirs = await journal(photo()), { blob } = await theirs.vault.driveFile()
  storage = useDatabase()
  const mine = [photo(), photo(), photo()], late = photo(), { vault, store } = await journal(...mine)
  const other = where === 'the same tab' ? store : createStore(await unlock(PASSWORD))
  // Two photos were already copied. The third is on its way.
  let count = 0
  const copy = await openCopy(blob, PASSWORD), pause = () => duringEncryption('photo/' + copy.journalId, async () => { if (++count < 3) return void pause(); await add(other, late, 'Saved meanwhile') })
  pause()
  const joined = await vault.joinWith(copy)
  assert.equal(count, 3)
  assert.equal(joined.journalId, copy.journalId)
  assert.ok(notes(joined.journal).includes('Saved meanwhile'))
  assert.equal(listLooks(joined.journal).length, 5)
  for (const picture of [...mine, late]) assert.deepEqual(await bytesOf(await joined.photo(picture.id)), await bytesOf(picture.blob))
  joined.close()
  assert.equal(listLooks((await unlock(PASSWORD)).journal).length, 5)
})

test('combining that fails leaves the journal here complete and nothing behind', async () => {
  const theirs = await journal(photo()), { blob } = await theirs.vault.driveFile()
  storage = useDatabase()
  const mine = [photo(), photo()], { vault, store } = await journal(...mine), before = canonical(vault.journal)
  const copy = await openCopy(blob, PASSWORD)
  duringEncryption('photo/' + copy.journalId, () => { storage.failNextPut = true })
  await assert.rejects(vault.joinWith(copy), { code: 'FULL' })
  assert.equal(canonical(vault.journal), before)
  assert.ok([...storage.rows('lookleaf-vault', 'photos').keys()].every(key => key.startsWith(vault.journalId)))
  for (const picture of mine) assert.ok(await vault.photo(picture.id))
  await add(store, photo())
  assert.equal(listLooks((await unlock(PASSWORD)).journal).length, 3)
})

test('combining gives up with a clear message if the journal never rests', async () => {
  const theirs = await journal(photo()), { blob } = await theirs.vault.driveFile()
  storage = useDatabase()
  const { vault, store } = await journal(photo()), copy = await openCopy(blob, PASSWORD)
  let liked = false
  const busy = () => duringEncryption('journal/' + copy.journalId, async () => {
    await store.update((journal, clock) => changeLook(journal, clock, Object.keys(journal.looks)[0], { liked: liked = !liked }))
    busy()
  })
  const stop = busy()
  await assert.rejects(vault.joinWith(copy), { code: 'BUSY' })
  stop()
  delete crypto.subtle.encrypt
  const again = await unlock(PASSWORD)
  assert.equal(again.journalId, vault.journalId)
  assert.ok(await again.photo(allPhotos(again.journal)[0].id))
})

test('a save that arrives after combining is refused, not lost silently', async () => {
  const theirs = await journal(photo()), { blob } = await theirs.vault.driveFile()
  storage = useDatabase()
  const { vault, store } = await journal(photo()), old = createStore(await unlock(PASSWORD))
  await vault.joinWith(await openCopy(blob, PASSWORD))
  await assert.rejects(add(store, photo()), { code: 'CLOSED' })
  await assert.rejects(add(old, photo()), { code: 'REPLACED' })
})
