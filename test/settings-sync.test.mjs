// Everything Settings promises about syncing, on two and three simulated
// devices. The AI key has its own tests in keys.test.mjs.
import assert from 'node:assert/strict'
import test from 'node:test'
import { aboutText, addLook, addMemory, changeMemory, deleteLook, listLooks, memories, newId, preference, remove, setPreference, setRemember, writeAbout } from '../src/journal/edit.mjs'
import { findKey, saveKey } from '../src/journal/keys.mjs'
import { PREFERENCES, canonical } from '../src/journal/model.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { firstDevice, newDrive, nextDevice } from './fixtures/device.mjs'
import { blobs, bytesOf, photo } from './fixtures/journal.mjs'

const same = (...devices) => { for (const other of devices.slice(1)) assert.equal(canonical(other.vault.journal), canonical(devices[0].vault.journal)) }
const add = (device, picture, note = 'Fictional look') => device.update((journal, clock) => addLook(journal, clock, { note, date: '2026-05-01', photos: [picture] }), blobs(picture))
async function three(options) {
  const cloud = newDrive(), a = await firstDevice(cloud, options)
  return { cloud, a, b: await nextDevice(cloud), c: await nextDevice(cloud) }
}
// Until nobody has news for anybody.
async function settle(...devices) { for (let i = 0; i < 2; i++) for (const device of devices) await device.sync() }
const trashed = cloud => [...cloud.drive.files.values()].filter(file => file.trashedAt)

// In the shape of the data contract. The Chat package has its own functions.
function talk(journal, clock, { id = newId(), text, photos }) {
  journal.conversations[id] ??= { created: Date.now(), title: { value: 'Fictional chat', at: clock.tick() }, useAbout: { value: true, at: clock.tick() }, messages: {} }
  journal.conversations[id].messages[newId()] = { role: 'user', text, at: clock.tick(), ...(photos ? { photos } : {}) }
  return id
}
const texts = (device, id) => Object.values(device.vault.journal.conversations[id]?.messages ?? {}).map(message => message.text).sort()

test('About Me and memories agree on three devices, and no version gets lost', async () => {
  const { cloud, a, b, c } = await three()
  await a.update((journal, clock) => { writeAbout(journal, clock, 'I like navy', ''); setRemember(journal, clock, true) })
  const kept = await a.update((journal, clock) => addMemory(journal, clock, 'Prefers flat shoes'))
  const gone = await a.update((journal, clock) => addMemory(journal, clock, 'Fictional mistake'))
  await settle(a, b, c)
  assert.equal(aboutText(c.vault.journal), 'I like navy')
  assert.equal(c.vault.journal.about.remember.value, true)
  // c is offline. It edits what a changes and b deletes meanwhile.
  await c.update((journal, clock) => { writeAbout(journal, clock, 'I like navy and linen', 'I like navy'); changeMemory(journal, clock, gone, 'Edited offline') })
  await a.update((journal, clock) => { writeAbout(journal, clock, 'I like navy. I walk a lot.', 'I like navy'); changeMemory(journal, clock, kept, 'Prefers flat shoes at work') })
  await b.update((journal, clock) => remove(journal, clock, gone))
  await a.sync(); await b.sync(); await a.sync()
  await settle(c, a, b)
  same(a, b, c)
  assert.deepEqual(memories(c.vault.journal).map(item => item.text), ['Prefers flat shoes at work'])
  for (const text of ['I like navy and linen', 'I like navy. I walk a lot.']) assert.ok(aboutText(a.vault.journal).includes(text))
  assert.ok(cloud.journals().every(file => !file.bytes.includes('navy')))
})

test('conversations agree on three devices, and photos that were only asked about stay where they are', async () => {
  const { cloud, a, b, c } = await three(), asked = photo(), id = newId()
  await a.update((journal, clock) => talk(journal, clock, { id, text: 'From a', photos: [{ id: asked.id, width: asked.width, height: asked.height }] }),
    { chatPhotos: [{ conversation: id, id: asked.id, blob: asked.blob }] })
  await settle(a, b, c)
  await b.update((journal, clock) => talk(journal, clock, { id, text: 'From b' }))
  await c.update((journal, clock) => talk(journal, clock, { id, text: 'From c' }))
  await settle(b, c, a)
  same(a, b, c)
  assert.deepEqual(texts(a, id), ['From a', 'From b', 'From c'])
  assert.equal(cloud.photos().length, 0)
  useDatabase(a.database)
  assert.deepEqual(await bytesOf(await a.vault.chatPhoto(id, asked.id)), await bytesOf(asked.blob))
  useDatabase(b.database)
  assert.equal(await b.vault.chatPhoto(id, asked.id), null)

  // c is offline and goes on writing in a conversation that b deletes.
  await c.update((journal, clock) => talk(journal, clock, { id, text: 'Late' }))
  await b.update((journal, clock) => remove(journal, clock, id, ...Object.keys(journal.conversations[id].messages)))
  await settle(b, a)
  assert.equal(a.database.rows('lookleaf-vault', 'photos').size, 0, 'the cached photo goes too')
  await settle(c, a, b)
  same(a, b, c)
  assert.deepEqual(a.vault.journal.conversations, {})
})

test('every setting reaches a third device that comes back late, each on its own', async () => {
  const { a, b, c } = await three(), chosen = { autoLock: false, lockMinutes: 45, clarity: 'detail', storageLimit: 500, drivePhotos: 'encrypted', driveDelete: 'trash',
    chatLimit: 20, askBeforeSending: false, pictureNotice: false }
  assert.deepEqual(Object.keys(chosen).sort(), Object.keys(PREFERENCES).sort())
  await c.update((journal, clock) => setPreference(journal, clock, 'clarity', 'compact')) // offline, earlier
  await new Promise(resolve => setTimeout(resolve, 5))
  for (const [name, value] of Object.entries(chosen)) await [a, b][name.length % 2].update((journal, clock) => setPreference(journal, clock, name, value))
  await settle(a, b)
  await new Promise(resolve => setTimeout(resolve, 5))
  await c.update((journal, clock) => setPreference(journal, clock, 'chatLimit', 30)) // offline, later
  await settle(c, a, b)
  same(a, b, c)
  for (const [name, value] of Object.entries({ ...chosen, chatLimit: 30 })) for (const device of [a, b, c]) assert.equal(preference(device.vault.journal, name), value, name)
})

for (const kind of ['ordinary', 'encrypted']) {
  test(kind + ' photos: deleting for good and to the Trash reaches a device that returns late', async () => {
    const { cloud, a, b, c } = await three({ photos: kind }), first = photo(), second = photo()
    const lost = await add(a, first, 'For good'), binned = await add(a, second, 'To the Trash')
    await settle(a, b, c)
    assert.equal(cloud.photos().length, 2)
    // c is offline, still has both looks and edits one of them.
    await c.update((journal, clock) => { journal.looks[lost].liked = true; journal.looks[lost].at.liked = clock.tick() })
    await b.update((journal, clock) => deleteLook(journal, clock, lost))
    await b.update((journal, clock) => setPreference(journal, clock, 'driveDelete', 'trash'))
    await b.update((journal, clock) => deleteLook(journal, clock, binned))
    await settle(b, a)
    assert.equal(cloud.photos().length, 0)
    assert.deepEqual(trashed(cloud).map(file => file.appProperties.photoId), [second.id], 'only one is in the Trash')
    await settle(c, a, b)
    same(a, b, c)
    assert.deepEqual(listLooks(c.vault.journal), [])
    for (const device of [a, b, c]) assert.equal(device.database.rows('lookleaf-vault', 'photos').size, 0)
    assert.equal(cloud.photos().length, 0, 'the late device brings nothing back')
    // Put back by hand, the picture is not a look. The next sync removes it.
    await cloud.cloud().restore(trashed(cloud)[0].id)
    assert.equal(cloud.photos().length, 1)
    await a.sync()
    assert.equal(cloud.photos().length, 0)
  })
}

test('a photo that only one device has is announced and arrives when that device returns', async () => {
  const { cloud, a, b, c } = await three(), picture = photo()
  await add(a, picture)
  await a.sync()
  // The file is lost in Drive before anyone else has read it.
  await cloud.cloud().remove(cloud.photos()[0].id)
  assert.equal((await b.sync()).waiting, 1)
  assert.equal((await c.sync()).waiting, 1)
  assert.equal(listLooks(c.vault.journal).length, 1, 'the look and its note are there')
  assert.equal((await a.sync()).uploaded, 1)
  for (const device of [b, c]) {
    assert.equal((await device.sync()).waiting, 0)
    useDatabase(device.database)
    assert.deepEqual(await bytesOf(await device.vault.photo(picture.id)), await bytesOf(picture.blob))
  }
  same(a, b, c)
  assert.equal(cloud.photos().length, 1)
})

test('deleting a look whose photo exists on one device only leaves nothing anywhere', async () => {
  const { cloud, a, b } = await three(), id = await add(a, photo())
  await a.sync()
  await cloud.cloud().remove(cloud.photos()[0].id)
  await b.sync()
  await b.update((journal, clock) => deleteLook(journal, clock, id))
  await settle(b, a)
  assert.equal(cloud.photos().length, 0)
  assert.equal(a.database.rows('lookleaf-vault', 'photos').size, 0)
})

test('a device with a key of its own takes over the synced one with all other news', async () => {
  const { a, b, c } = await three(), own = 'sk-fictional-not-a-real-key-000000001', common = 'sk-fictional-not-a-real-key-000000002'
  useDatabase(c.database)
  await saveKey(c, own, { remember: true })
  useDatabase(b.database)
  await saveKey(b, common, { sync: true })
  await settle(b, a, c)
  same(a, b, c)
  for (const device of [a, b, c]) {
    useDatabase(device.database)
    assert.deepEqual(await findKey(device), { key: common, place: 'sync' })
  }
})
