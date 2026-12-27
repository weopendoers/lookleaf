import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { addLook, allPhotos, changeLook, deleteLook, listLooks, preference, setPreference } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, erase, exists, openCopy, unlock, unlockAfterReload } from '../src/vault/vault.mjs'
import { VAULT_DATABASE } from '../src/names.mjs'
import { NEXT_PASSWORD, PASSWORD, blobs, bytesOf, photo, writeNote } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'

let storage
beforeEach(() => { storage = useDatabase() })
const photoRows = () => storage.rows(VAULT_DATABASE, 'photos')

async function journalWith(...pictures) {
  const vault = await create(PASSWORD), store = createStore(vault), ids = []
  for (const picture of pictures) {
    ids.push(await store.update((journal, clock) => addLook(journal, clock, { note: 'Fictional look', photos: [picture] }), blobs(picture)))
  }
  return { vault, store, ids }
}
async function storedText() {
  const parts = []
  for (const stores of storage.databases.values()) {
    for (const rows of stores.values()) for (const [key, value] of rows) {
      parts.push(key)
      for (const item of value instanceof Blob ? [value] : Object.values(value)) {
        parts.push(item instanceof Blob ? (await bytesOf(item)).toString('latin1') : JSON.stringify(item) ?? '')
      }
    }
  }
  return parts.join('\n')
}

test('creates, locks and opens a journal with one photo', async () => {
  assert.equal(await exists(), false)
  await assert.rejects(unlock(PASSWORD), { code: 'MISSING' })
  await assert.rejects(create('short'), { code: 'PASSWORD' })
  const picture = photo('Fictional picture'), { vault, ids } = await journalWith(picture)
  assert.equal(await exists(), true)
  await assert.rejects(create(PASSWORD), { code: 'EXISTS' })
  const stored = await storedText()
  assert.ok(!stored.includes('Fictional') && !stored.includes(PASSWORD))
  vault.close()
  assert.equal(vault.journal, null)
  await assert.rejects(vault.photo(picture.id), { code: 'CLOSED' })
  await assert.rejects(unlock('Fictional wrong password'), { code: 'AUTH' })
  await assert.rejects(unlock(''), { code: 'AUTH' })
  const again = await unlock(PASSWORD)
  assert.equal(again.device, (await unlock(PASSWORD)).device)
  assert.equal(listLooks(again.journal)[0].id, ids[0])
  assert.deepEqual(await bytesOf(await again.photo(picture.id)), await bytesOf(picture.blob))
  assert.equal((await again.photo(picture.id)).type, 'image/jpeg')
  assert.equal(await again.photo(crypto.randomUUID()), null)
  assert.ok(await again.size() > picture.size)
})

test('refuses photos that do not match, and saves nothing when the device is full', async () => {
  const { vault, store } = await journalWith(), picture = photo(), other = photo()
  const add = (item, blob) => store.update((journal, clock) => { addLook(journal, clock, { photos: [item] }) }, { photos: new Map([[item.id, blob]]) })
  await assert.rejects(add(picture, other.blob), { code: 'INVALID_PHOTO' })
  await assert.rejects(store.update(() => {}, blobs(picture)), { code: 'INVALID_PHOTO' })
  storage.failNextPut = true
  await assert.rejects(add(picture, picture.blob), { code: 'FULL' })
  assert.deepEqual([vault.journal.looks, photoRows().size], [{}, 0])
  await add(picture, picture.blob)
  assert.equal(photoRows().size, 1)
})

test('deleting a look removes its photo from the device at once', async () => {
  const pictures = [photo(), photo()], { vault, store, ids } = await journalWith(...pictures)
  await store.update((journal, clock) => deleteLook(journal, clock, ids[0]))
  assert.deepEqual([...await vault.storedPhotos()], [pictures[1].id])
  assert.equal(photoRows().size, 1)
})

test('two tabs save one after another and keep both changes', async () => {
  const { store, ids } = await journalWith(photo())
  const second = await unlock(PASSWORD), other = createStore(second), heard = []
  other.subscribe(source => heard.push(source))
  await store.update((journal, clock) => changeLook(journal, clock, ids[0], { liked: true }))
  await other.update((journal, clock) => writeNote(journal, clock, ids[0], 'From the other tab'))
  assert.deepEqual(heard, ['tab', 'here'])
  await store.refresh()
  const [look] = listLooks(store.get())
  assert.deepEqual([look.liked, look.note], [true, 'From the other tab'])
  await erase()
  await assert.rejects(other.refresh(), { code: 'REPLACED' })
})

test('moved or changed ciphertext is refused', async () => {
  const [a, b] = [photo(), photo()], { vault } = await journalWith(a, b)
  const [first, second] = [...photoRows().keys()]
  photoRows().set(first, photoRows().get(second))
  const id = first.split('/')[2]
  await assert.rejects(vault.photo(id), { code: 'CORRUPT_PHOTO' })
  await assert.rejects(vault.sealedPhoto(id), { code: 'CORRUPT_PHOTO' })
})

test('one damaged photo does not stop a backup, and is counted', async () => {
  const [a, b, c] = [photo(), photo(), photo()], { vault } = await journalWith(a, b, c), key = item => [...photoRows().keys()].find(name => name.endsWith(item.id))
  photoRows().set(key(a), new Blob([new Uint8Array(100)]))
  photoRows().delete(key(b))
  const { blob, photos, absent, damaged } = await vault.backup()
  assert.deepEqual([photos, absent, damaged], [1, 1, 1])
  assert.ok(!(await vault.storedPhotos()).has(a.id), 'a damaged photo counts as missing')
  storage = useDatabase()
  const restored = await (await openCopy(blob, PASSWORD)).install()
  assert.deepEqual([...await restored.storedPhotos()], [c.id])
  assert.equal(listLooks(restored.journal).length, 3)
})

test('a new password replaces the old one without touching photos', async () => {
  const picture = photo(), { vault } = await journalWith(picture)
  const [sealed] = photoRows().values()
  await assert.rejects(vault.changePassword({ password: 'Fictional wrong password', next: NEXT_PASSWORD }), { code: 'AUTH' })
  await assert.rejects(vault.changePassword({ password: PASSWORD, next: 'aaaaaaaaaaaaaaaa' }), { code: 'PASSWORD' })
  await vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD })
  assert.deepEqual(await bytesOf([...photoRows().values()][0]), await bytesOf(sealed))
  vault.close()
  await assert.rejects(unlock(PASSWORD), { code: 'AUTH' })
  assert.deepEqual(await bytesOf(await (await unlock(NEXT_PASSWORD)).photo(picture.id)), await bytesOf(picture.blob))
})

test('a refresh opens the journal without the password, until it is locked', async () => {
  const { vault } = await journalWith(photo()), pass = vault.reloadPass
  vault.close()
  assert.equal(vault.reloadPass, null)
  const again = await unlockAfterReload(pass)
  assert.equal(Object.keys(again.journal.looks).length, 1)
  assert.ok(again.reloadPass.wrapped)
  await assert.rejects(unlockAfterReload({ ...pass, secret: new Uint8Array(32) }))
})

test('secrets of this device are encrypted and can be removed', async () => {
  const { vault } = await journalWith()
  assert.equal(await vault.secret('openai'), null)
  await vault.setSecret('openai', { key: 'fictional-key' })
  assert.ok(!(await storedText()).includes('fictional-key'))
  assert.deepEqual(await vault.secret('openai'), { key: 'fictional-key' })
  assert.ok(!(await bytesOf((await vault.backup()).blob)).includes('openai'))
  await vault.setSecret('openai', null)
  assert.equal(await vault.secret('openai'), null)
})

test('two tabs changing one secret do not undo each other', async () => {
  const { vault } = await journalWith(), other = await unlock(PASSWORD)
  await vault.setSecret('drive', { on: true })
  await Promise.all([vault.changeSecret('drive', old => ({ ...old, a: 1 })), other.changeSecret('drive', old => ({ ...old, b: 2 }))])
  assert.deepEqual(await vault.secret('drive'), { on: true, a: 1, b: 2 })
  await other.setSecret('drive', null)
  assert.equal(await vault.changeSecret('drive', old => old ? { ...old, c: 3 } : undefined), undefined)
  assert.equal(await vault.secret('drive'), null)
})

test('a backup restores every look and photo in a new browser', async () => {
  const pictures = [photo('one', 900), photo('two', 70_000)], { vault } = await journalWith(...pictures)
  const { blob, photos, absent } = await vault.backup()
  assert.deepEqual([photos, absent], [2, 0])
  assert.ok(!(await bytesOf(blob)).includes('Fictional'))
  storage = useDatabase()
  await assert.rejects(openCopy(blob, NEXT_PASSWORD), { code: 'AUTH' })
  const copy = await openCopy(blob, PASSWORD), steps = []
  assert.equal(await exists(), false)
  const restored = await copy.install({ progress: (done, total) => steps.push([done, total]) })
  assert.deepEqual(steps, [[1, 2], [2, 2]])
  assert.deepEqual(restored.journal, vault.journal)
  assert.notEqual(restored.device, vault.device)
  for (const picture of pictures) assert.deepEqual(await bytesOf(await restored.photo(picture.id)), await bytesOf(picture.blob))
  await assert.rejects(copy.install(), { code: 'EXISTS' })
})

test('a damaged, cut or foreign file is refused and leaves the browser empty', async () => {
  const { vault } = await journalWith(photo(), photo()), { blob } = await vault.backup()
  const bytes = await bytesOf(blob)
  storage = useDatabase()
  await assert.rejects(openCopy(new Blob(['not a backup at all']), PASSWORD), { code: 'INVALID_FILE' })
  await assert.rejects(openCopy(new Blob([bytes.subarray(0, -1)]), PASSWORD), { code: 'INVALID_FILE' })
  await assert.rejects(openCopy(new Blob([bytes, 'x']), PASSWORD), { code: 'INVALID_FILE' })
  await assert.rejects(openCopy(new Blob([bytes.subarray(0, 700)]), PASSWORD), { code: 'INVALID_FILE' })
  const damaged = Buffer.from(bytes)
  damaged[damaged.length - 5] ^= 1
  await assert.rejects((await openCopy(new Blob([damaged]), PASSWORD)).install(), { code: 'CORRUPT' })
  assert.equal(await exists(), false)
  // Starting again clears what the failed restore had already copied.
  await create(PASSWORD)
  assert.equal(photoRows().size, 0)
})

test('photos that are not on this device are left out of a backup and counted', async () => {
  const pictures = [photo(), photo()], { vault } = await journalWith(...pictures)
  photoRows().delete([...photoRows().keys()][0])
  const { blob, absent } = await vault.backup()
  assert.equal(absent, 1)
  storage = useDatabase()
  const restored = await (await openCopy(blob, PASSWORD)).install()
  assert.equal(allPhotos(restored.journal).length, 2)
  assert.equal((await restored.storedPhotos()).size, 1)
})

test('photos from a chat stay on this device and go with their conversation', async () => {
  const { vault, store } = await journalWith(photo()), chat = crypto.randomUUID(), asked = photo('Fictional question')
  await store.update((journal, clock) => { journal.conversations[chat] = { created: 1, title: { value: '', at: clock.tick() },
    useAbout: { value: false, at: clock.tick() }, messages: { [crypto.randomUUID()]: { role: 'user', text: '', at: clock.tick(), photos: [{ id: asked.id, width: asked.width, height: asked.height }] } } } },
  { chatPhotos: [{ conversation: chat, id: asked.id, blob: asked.blob }] })
  assert.deepEqual(await bytesOf(await vault.chatPhoto(chat, asked.id)), await bytesOf(asked.blob))
  assert.equal((await vault.backup()).photos, 1)
  assert.equal((await vault.storedPhotos()).size, 1)
  await store.update((journal, clock) => { journal.deleted[chat] = { at: clock.tick(), drive: 'forever' }; delete journal.conversations[chat] })
  assert.equal(await vault.chatPhoto(chat, asked.id), null)
})

test('small copies stay on this device and go with their photo', async () => {
  const pictures = [photo(), photo()], [one, two] = pictures, { vault, store, ids } = await journalWith(...pictures)
  const small = new Blob(['Fictional small copy'], { type: 'image/jpeg' }), names = () => [...photoRows().keys()].filter(key => key.includes('/small/'))
  assert.equal(await vault.smallPhoto(one.id), null)
  for (const { id } of pictures) await vault.keepSmallPhoto(id, small)
  assert.deepEqual(await bytesOf(await vault.smallPhoto(one.id)), await bytesOf(small))
  assert.ok(!(await storedText()).includes('Fictional small copy'))
  assert.deepEqual([...await vault.storedPhotos()].sort(), pictures.map(({ id }) => id).sort())
  assert.equal((await vault.backup()).photos, 2)
  // One that belongs to another photo counts as missing.
  const [first, second] = [one, two].map(({ id }) => names().find(key => key.endsWith(id)))
  photoRows().set(second, photoRows().get(first))
  assert.equal(await vault.smallPhoto(two.id), null)
  await store.update((journal, clock) => deleteLook(journal, clock, ids[0]))
  assert.deepEqual(names(), [second])
  // Finished just after the look was deleted.
  await vault.keepSmallPhoto(one.id, small)
  assert.deepEqual(names(), [second])
  assert.equal(await vault.smallPhoto(one.id), null)
})

test('a photo from Drive is checked and only kept while its look exists', async () => {
  const picture = photo(), { vault, store, ids } = await journalWith(picture)
  const sealed = await vault.sealedPhoto(picture.id)
  photoRows().clear()
  await assert.rejects(vault.addPhoto(picture.id, photo().blob), { code: 'CORRUPT_PHOTO' })
  await assert.rejects(vault.addSealedPhoto(picture.id, new Blob([await sealed.arrayBuffer(), 'x'])), { code: 'CORRUPT_PHOTO' })
  // Sealed with this journal's key for this photo, but another picture.
  const wrong = photo('Another picture'), twin = await unlock(PASSWORD), change = { ...picture, sha256: wrong.sha256, size: wrong.size, blob: wrong.blob }
  twin.journal.looks[ids[0]].photos[picture.id].sha256 = wrong.sha256
  await twin.addPhoto(picture.id, change.blob)
  const swapped = [...photoRows().values()][0]
  photoRows().clear()
  assert.equal(await vault.isSealedPhoto(picture.id, swapped), false)
  await assert.rejects(vault.addSealedPhoto(picture.id, swapped), { code: 'CORRUPT_PHOTO' })
  assert.equal(await vault.addSealedPhoto(picture.id, sealed), true)
  assert.equal(await vault.addPhoto(picture.id, picture.blob), true)
  await store.update((journal, clock) => deleteLook(journal, clock, ids[0]))
  assert.equal(await vault.addPhoto(picture.id, picture.blob), false)
  assert.equal(photoRows().size, 0)
})

test('two separate journals can be combined under the other password', async () => {
  const mine = photo('mine'), theirs = photo('theirs')
  const remote = await journalWith(theirs), { blob } = await remote.vault.driveFile()
  storage = useDatabase()
  const { vault } = await journalWith(mine)
  await vault.keepSmallPhoto(mine.id, mine.blob)
  await vault.setSecret('openai', 'fictional-key')
  const joined = await vault.joinWith(await openCopy(blob, PASSWORD))
  assert.equal(joined.journal.access.at, remote.vault.journal.access.at, 'the password keeps its own stamp')
  assert.equal(joined.journalId, remote.vault.journalId)
  assert.equal(listLooks(joined.journal).length, 2)
  assert.deepEqual(await bytesOf(await joined.photo(mine.id)), await bytesOf(mine.blob))
  assert.equal(await joined.photo(theirs.id), null)
  assert.equal(await joined.secret('openai'), 'fictional-key')
  assert.equal(photoRows().size, 1)
  joined.close()
  assert.equal(listLooks((await unlock(PASSWORD)).journal).length, 2)
})

test('combining keeps how the journal in Drive stores its photos', async () => {
  const remote = await journalWith()
  await remote.store.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'encrypted'))
  const { blob } = await remote.vault.driveFile()
  storage = useDatabase()
  const { vault, store } = await journalWith()
  await store.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'ordinary')) // chosen later
  const joined = await vault.joinWith(await openCopy(blob, PASSWORD))
  assert.equal(preference(joined.journal, 'drivePhotos'), 'encrypted')
  // A journal in Drive without a choice leaves the one made here.
  storage = useDatabase()
  const plain = await (await journalWith()).vault.driveFile()
  storage = useDatabase()
  const here = await journalWith()
  await here.store.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'ordinary'))
  assert.equal(preference((await here.vault.joinWith(await openCopy(plain.blob, PASSWORD))).journal, 'drivePhotos'), 'ordinary')
})

test('a connection that the browser ended in the background is made again', async () => {
  const picture = photo(), { vault, store, ids: [id] } = await journalWith(picture)
  storage.cut()
  assert.deepEqual(await bytesOf(await vault.photo(picture.id)), await bytesOf(picture.blob))
  storage.cut()
  await store.update((journal, clock) => writeNote(journal, clock, id, 'Written after coming back'))
  assert.equal(listLooks((await unlock(PASSWORD)).journal)[0].note, 'Written after coming back')
  // A locked journal stays locked.
  vault.close()
  await assert.rejects(vault.photo(picture.id), { code: 'CLOSED' })
})
