import assert from 'node:assert/strict'
import test from 'node:test'
import { addLook, changeLook, deleteLook, listLooks, preference, setPreference } from '../src/journal/edit.mjs'
import { PREFERENCES, canonical } from '../src/journal/model.mjs'
import { createStore } from '../src/journal/store.mjs'
import { createCloud } from '../src/drive/cloud.mjs'
import { syncOnce } from '../src/drive/sync.mjs'
import { writeFile } from '../src/vault/file.mjs'
import { create, openCopy, unlock } from '../src/vault/vault.mjs'
import { NEXT_PASSWORD, PASSWORD, blobs, bytesOf, photo, writeNote } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { firstDevice, never, newDrive, nextDevice } from './fixtures/device.mjs'

const add = (device, picture, fields = {}) => device.update((journal, clock) => addLook(journal, clock, { note: 'Fictional look', date: '2026-05-01', photos: [picture], ...fields }), blobs(picture))
const same = (a, b) => assert.equal(canonical(a.vault.journal), canonical(b.vault.journal))
const paths = cloud => [...cloud.drive.files.values()].filter(file => file.bytes).map(file => cloud.drive.path(file))

test('one device stores the journal once and each photo once', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud), picture = photo()
  await add(device, picture)
  assert.equal((await device.sync()).uploaded, 1)
  assert.equal(cloud.journals().length, 1)
  const [name] = paths(cloud).filter(path => path.includes('/Photos/'))
  assert.equal(name, 'OpenDoers/Lookleaf/Photos/2026-05-01 ' + picture.id.slice(0, 8) + '.jpg')
  assert.match(paths(cloud).find(path => path.includes('/Journal/')), /^OpenDoers\/Lookleaf\/Journal\/Lookleaf \d{4}-\d\d-\d\d [0-9a-f]{8}\.lookleaf$/)
  assert.deepEqual(cloud.photos()[0].bytes, await bytesOf(picture.blob))
  assert.ok(!cloud.journals()[0].bytes.includes('Fictional'))
  // Changing a note sends the small journal again, never the photo.
  await device.update((journal, clock) => writeNote(journal, clock, listLooks(journal)[0].id, 'Changed'))
  assert.equal((await device.sync()).uploaded, 0)
  assert.deepEqual([cloud.journals().length, cloud.photos().length], [1, 1])
  // Nothing new means nothing is written.
  cloud.google.log.length = 0
  await device.sync()
  assert.ok(cloud.google.log.every(entry => entry.method === 'GET'))
})

test('sync skips stale journal files when a note changes during preparation', async () => {
  for (const edits of [0, 1, 5, 6]) {
    const cloud = newDrive(), device = await firstDevice(cloud), id = await add(device, photo())
    const { driveFile } = device.vault
    let prepared = 0
    device.vault.driveFile = async () => {
      const file = await driveFile()
      prepared++
      if (prepared <= edits) await device.update((journal, clock) => writeNote(journal, clock, id, 'Edit ' + prepared))
      return file
    }
    cloud.google.log.length = 0
    await device.sync()
    // With all six rounds interrupted, the next run picks up the edit.
    if (edits === 6) {
      assert.ok(cloud.google.log.every(entry => entry.method === 'GET'))
      await device.sync()
    }
    assert.equal(prepared, edits + 1)
    assert.equal(cloud.google.log.filter(entry => entry.method === 'POST').length, 2) // journal and photo
    same(device, await nextDevice(cloud))
  }
})

test('two devices exchange looks, edits and photos', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), first = photo(), second = photo()
  const id = await add(a, first)
  await a.sync()
  const b = await nextDevice(cloud)
  same(a, b)
  assert.deepEqual(await bytesOf(await b.vault.photo(first.id)), await bytesOf(first.blob))
  await a.update((journal, clock) => writeNote(journal, clock, id, 'From A', { liked: true }))
  await b.update((journal, clock) => writeNote(journal, clock, id, 'From B'))
  await add(b, second)
  await a.sync(); await b.sync(); await a.sync()
  same(a, b)
  const look = listLooks(a.vault.journal).find(item => item.id === id)
  assert.deepEqual([look.liked, look.note], [true, 'From A\n\nFrom B'])
  useDatabase(a.database)
  assert.deepEqual(await bytesOf(await a.vault.photo(second.id)), await bytesOf(second.blob))
  assert.equal(cloud.journals().length, 1)
})

test('deleting a look removes it from both devices and from Drive', async () => {
  for (const mode of ['forever', 'trash']) {
    const cloud = newDrive(), a = await firstDevice(cloud)
    await a.update((journal, clock) => setPreference(journal, clock, 'driveDelete', mode))
    const id = await add(a, photo())
    await a.sync()
    const b = await nextDevice(cloud)
    await b.update((journal, clock) => writeNote(journal, clock, id, 'Edited while the other device deletes'))
    await a.update((journal, clock) => deleteLook(journal, clock, id))
    assert.equal((await a.sync()).deleted, 1)
    await b.sync(); await a.sync()
    same(a, b)
    assert.deepEqual(listLooks(b.vault.journal), [])
    assert.equal(b.database.rows('lookleaf-vault', 'photos').size, 0)
    assert.equal(cloud.photos().length, 0)
    assert.equal([...cloud.drive.files.values()].filter(file => file.trashedAt).length, mode === 'trash' ? 1 : 0)
  }
})

test('encrypted photos are single files that only the journal can open', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud, { photos: 'encrypted' }), picture = photo('Fictional picture bytes')
  await add(a, picture)
  await a.sync()
  const [file] = cloud.photos()
  assert.equal(file.mimeType, 'application/octet-stream')
  assert.ok(!file.bytes.includes('Fictional') && !/2026/.test(file.name))
  const b = await nextDevice(cloud)
  assert.deepEqual(await bytesOf(await b.vault.photo(picture.id)), await bytesOf(picture.blob))
})

test('changing between ordinary and encrypted photos replaces every file', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), pictures = [photo(), photo()]
  for (const picture of pictures) await add(a, picture)
  await a.sync()
  const b = await nextDevice(cloud)
  await b.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'encrypted'))
  await b.sync()
  assert.deepEqual(cloud.photos().map(file => file.mimeType), Array(2).fill('application/octet-stream'))
  assert.ok(![...cloud.drive.files.values()].some(file => file.mimeType === 'image/jpeg'), 'no readable picture is left, not even in the Trash')
  await a.sync()
  assert.equal(preference(a.vault.journal, 'drivePhotos'), 'encrypted')
  assert.equal(cloud.photos().length, 2)
})

test('full storage, an expired sign-in and limits are named and change nothing here', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud)
  await add(device, photo())
  const before = canonical(device.vault.journal)
  cloud.drive.other = cloud.drive.limit
  await assert.rejects(device.sync(), { code: 'DRIVE_FULL' })
  cloud.drive.other = 0
  cloud.google.faults.status = 429
  cloud.google.faults.reason = 'rateLimitExceeded'
  await assert.rejects(device.sync(), { code: 'DRIVE_BUSY' })
  cloud.google.faults.status = 0
  const expired = cloud.cloud()
  cloud.google.expire()
  await assert.rejects(device.sync({ cloud: expired }), { code: 'DRIVE_SIGN_IN' })
  assert.equal(canonical(device.vault.journal), before)
  await device.sync()
  assert.equal(cloud.photos().length, 1)
})

test('a file that Google does not let the app delete holds up nothing else', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), first = photo(), second = photo(), { remove } = cloud.drive
  await add(a, first)
  await a.sync()
  const [look] = listLooks(a.vault.journal), kept = cloud.photos()[0].id
  let locked = true
  cloud.drive.remove = function (id) {
    if (locked && id === kept) throw Object.assign(Error('refused'), { status: 403, reason: 'insufficientFilePermissions' })
    return remove.call(this, id)
  }
  await a.update((journal, clock) => deleteLook(journal, clock, look.id))
  await add(a, second)
  const report = await a.sync()
  assert.deepEqual([report.refused, report.deleted, report.uploaded], [1, 0, 1])
  assert.equal(cloud.journals().length, 1)
  assert.equal((await a.sync()).refused, 1, 'it is tried again')
  locked = false
  assert.deepEqual((({ refused, deleted }) => [refused, deleted])(await a.sync()), [0, 1])
  assert.deepEqual(cloud.photos().map(file => file.appProperties.photoId), [second.id])
})

test('a refused deletion of an older journal file keeps later changes in sync', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud), { remove } = cloud.drive
  cloud.drive.remove = () => { throw Object.assign(Error('refused'), { status: 403, reason: 'insufficientFilePermissions' }) }
  await add(a, photo())
  assert.equal((await a.sync()).refused, 1)
  await b.sync()
  same(a, b)
  cloud.drive.remove = remove
  await a.sync()
  assert.equal(cloud.journals().length, 1)
})

test('a damaged journal file is reported and kept', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud)
  await add(b, photo())
  await b.sync()
  const [file] = cloud.journals(), bytes = Buffer.from(file.bytes)
  bytes[bytes.length - 3] ^= 1
  cloud.drive.change(file, { bytes, sha256Checksum: Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex') })
  const report = await a.sync()
  assert.equal(report.unreadable, 1)
  assert.ok(cloud.journals().some(item => item.id === file.id))
  await b.sync(); await a.sync()
  same(a, b)
})

test('a file from a newer version stops sync and is left alone', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud)
  await add(b, photo())
  await b.sync()
  // A real file, as the next format would write it.
  const [file] = cloud.journals(), copy = await openCopy(new Blob([file.bytes]), PASSWORD)
  const { blob } = await writeFile(copy.key, { journalId: copy.journalId, keyslot: copy.journal.access.keyslot }, { ...copy.journal, format: 2, extra: {} })
  cloud.drive.create({ name: 'newer', parents: [file.parent], appProperties: file.appProperties }, await bytesOf(blob))
  await assert.rejects(a.sync(), { code: 'NEWER_FORMAT' })
  assert.equal(cloud.journals().length, 2)
})

test('folders in the Trash or missing are never replaced silently', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud), app = cloud.drive.find('OpenDoers/Lookleaf')
  await add(device, photo())
  await device.sync()
  cloud.drive.trash(app.id)
  const size = cloud.drive.files.size
  await assert.rejects(device.sync(), { code: 'FOLDER_TRASHED' })
  assert.equal(cloud.drive.files.size, size)
  cloud.drive.restore(app.id)
  await device.sync()
  cloud.drive.remove(app.id)
  await assert.rejects(device.sync(), { code: 'FOLDER_MISSING' })
  await device.sync({ setup: true })
  assert.deepEqual([cloud.journals().length, cloud.photos().length], [1, 1])
  assert.equal(cloud.drive.children(cloud.drive.root).length, 1, 'the OpenDoers folder is used again')
})

test('sync stops while a folder is shared', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud)
  await add(device, photo())
  cloud.drive.change(cloud.drive.find('OpenDoers'), { people: ['someone@example.com'] })
  await assert.rejects(device.sync(), { code: 'FOLDER_SHARED' })
  assert.equal(cloud.photos().length, 0)
})

test('renamed folders and moved photos keep working, and a removed photo file returns', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud)
  await add(device, photo())
  await device.sync()
  cloud.drive.change(cloud.drive.find('OpenDoers/Lookleaf'), { name: 'My looks' })
  cloud.drive.change(cloud.photos()[0], { name: 'renamed.jpg', parent: cloud.drive.root })
  await device.sync()
  assert.equal(cloud.photos().length, 1)
  cloud.drive.remove(cloud.photos()[0].id)
  await device.sync()
  assert.equal(cloud.photos().length, 1)
})

test('a new password reaches the other device', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud)
  useDatabase(a.database)
  await a.vault.changePassword({ password: 'Fictional rehearsal only', next: NEXT_PASSWORD })
  await a.sync(); await b.sync()
  await assert.rejects(unlock('Fictional rehearsal only'), { code: 'AUTH' })
  same(a, b)
  assert.ok(await unlock(NEXT_PASSWORD))
})

test('a file over 5 MB is sent in one resumable upload', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud), big = photo('big', 6_000_000)
  await add(device, big)
  await device.sync()
  assert.equal(cloud.photos()[0].bytes.length, 6_000_000)
  assert.ok(cloud.google.log.some(entry => entry.method === 'PUT'))
})

const ruin = (device, picture) => {
  const rows = device.database.rows('lookleaf-vault', 'photos')
  rows.set([...rows.keys()].find(key => key.endsWith(picture.id)), new Blob([new Uint8Array(700)]))
}
const kinds = cloud => cloud.photos().map(file => file.mimeType).sort()
const [ORDINARY, ENCRYPTED] = ['image/jpeg', 'application/octet-stream']

for (const [from, to] of [['ordinary', 'encrypted'], ['encrypted', 'ordinary']]) {
  test('switching from ' + from + ' to ' + to + ' never gives up the last good copy of a photo', async () => {
    const cloud = newDrive(), a = await firstDevice(cloud, { photos: from }), pictures = [photo(), photo()]
    for (const picture of pictures) await add(a, picture)
    await a.sync()
    ruin(a, pictures[0])
    await a.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', to))
    await a.sync()
    assert.deepEqual(kinds(cloud), Array(2).fill(to === 'ordinary' ? ORDINARY : ENCRYPTED))
    const b = await nextDevice(cloud)
    // The damaged photo came back from Drive, here and on a new device.
    for (const device of [a, b]) {
      useDatabase(device.database)
      for (const picture of pictures) assert.deepEqual(await bytesOf(await device.vault.photo(picture.id)), await bytesOf(picture.blob))
    }
  })
}

test('a damaged file of the new kind does not replace the good one of the old kind', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), picture = photo()
  await add(a, picture)
  await a.sync()
  const [good] = cloud.photos()
  // Another device sent an encrypted file that cannot be opened. This one lost its own copy.
  const bad = cloud.drive.create({ name: 'Encrypted photo', parents: [good.parent], mimeType: ENCRYPTED, appProperties: good.appProperties }, Buffer.alloc(700))
  a.database.rows('lookleaf-vault', 'photos').clear()
  await a.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'encrypted'))
  await a.sync()
  assert.deepEqual(kinds(cloud), [ENCRYPTED])
  assert.ok(!cloud.photos().some(file => file.id === bad.id))
  const b = await nextDevice(cloud)
  assert.deepEqual(await bytesOf(await b.vault.photo(picture.id)), await bytesOf(picture.blob))
})

test('a photo found damaged on this device comes back from Drive', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), picture = photo()
  await add(a, picture)
  await a.sync()
  ruin(a, picture)
  useDatabase(a.database)
  await assert.rejects(a.vault.photo(picture.id), { code: 'CORRUPT_PHOTO' })
  assert.equal((await a.sync()).downloaded, 1)
  assert.deepEqual(await bytesOf(await a.vault.photo(picture.id)), await bytesOf(picture.blob))
})

test('one unreadable photo does not stop the sync of the others', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), pictures = [photo(), photo()]
  for (const picture of pictures) await add(a, picture)
  ruin(a, pictures[0])
  const report = await a.sync()
  assert.deepEqual([report.uploaded, report.waiting], [1, 1])
  assert.equal(cloud.journals().length, 1)
})

test('a picture replaced by hand in Drive is left alone and never taken in', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), picture = photo(), other = await bytesOf(photo('Edited by hand').blob)
  await add(a, picture)
  await a.sync()
  const [file] = cloud.photos()
  cloud.drive.change(file, { bytes: other, size: String(other.length), sha256Checksum: Buffer.from(await crypto.subtle.digest('SHA-256', other)).toString('hex') })
  await a.sync()
  assert.equal(cloud.photos().length, 2)
  a.database.rows('lookleaf-vault', 'photos').clear()
  await a.sync()
  assert.deepEqual(await bytesOf(await a.vault.photo(picture.id)), await bytesOf(picture.blob))
  await a.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', 'encrypted'))
  await a.sync()
  assert.ok(cloud.photos().some(item => item.id === file.id))
  assert.deepEqual(kinds(cloud), [ENCRYPTED, ORDINARY].sort())
})

test('the same words on two devices stop being sent after both know them', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), id = await add(a, photo(), { note: '' })
  await a.sync()
  const b = await nextDevice(cloud)
  for (const device of [a, b]) await device.update((journal, clock) => writeNote(journal, clock, id, 'Same words'))
  for (const device of [a, b, a, b]) await device.sync()
  same(a, b)
  cloud.google.log.length = 0
  for (const device of [a, b, a, b]) await device.sync()
  assert.ok(cloud.google.log.every(entry => entry.method === 'GET'))
})

test('a tab that missed a save takes it in before it syncs', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud)
  useDatabase(a.database)
  const vault = await unlock(PASSWORD), store = createStore(vault)
  await add(a, photo())
  await a.sync()
  const [file] = cloud.journals()
  await syncOnce({ vault, store, cloud: cloud.cloud(), folders: a.folders, read: a.read, signal: never })
  assert.equal(listLooks(store.get()).length, 1)
  assert.deepEqual(cloud.journals().map(item => item.id), [file.id], 'the newest file was not replaced by an older state')
})

test('a password changed later on another device wins over the one from combining', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), old = await openCopy(new Blob([cloud.journals()[0].bytes]), PASSWORD)
  useDatabase(a.database)
  await a.vault.changePassword({ password: PASSWORD, next: NEXT_PASSWORD })
  useDatabase()
  // Combined with a file from before the change, but later in time.
  const joined = await (await create('Fictional third journal words')).joinWith(old), store = createStore(joined)
  await store.merge(a.vault.journal)
  await assert.rejects(unlock(PASSWORD), { code: 'AUTH' })
  assert.ok(await unlock(NEXT_PASSWORD))
})

test('every setting syncs on its own, and the latest choice wins', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud), set = (device, name, value) => device.update((journal, clock) => setPreference(journal, clock, name, value))
  const chosen = { autoLock: false, lockMinutes: 45, clarity: 'detail', storageLimit: 500, drivePhotos: 'encrypted', driveDelete: 'trash', chatLimit: 20, askBeforeSending: false, pictureNotice: false }
  assert.deepEqual(Object.keys(chosen).sort(), Object.keys(PREFERENCES).sort())
  assert.deepEqual([preference(a.vault.journal, 'autoLock'), preference(a.vault.journal, 'lockMinutes')], [true, 2])
  // Different settings, half on each device.
  let i = 0
  for (const [name, value] of Object.entries(chosen)) await set(i++ % 2 ? a : b, name, value)
  await a.sync(); await b.sync(); await a.sync()
  same(a, b)
  for (const [name, value] of Object.entries(chosen)) assert.equal(preference(b.vault.journal, name), value, name)
  // The same setting. The later change wins, whoever syncs first.
  await set(a, 'lockMinutes', 10)
  await new Promise(resolve => setTimeout(resolve, 5))
  await set(b, 'lockMinutes', 3)
  await b.sync(); await a.sync(); await b.sync()
  same(a, b)
  assert.equal(preference(a.vault.journal, 'lockMinutes'), 3)
  // Settings travel in a backup.
  useDatabase(a.database)
  const { blob } = await a.vault.backup()
  assert.equal(preference((await openCopy(blob, PASSWORD)).journal, 'lockMinutes'), 3)
})

test('a synced AI key reaches the other device, is removed there after time offline, and is in no backup', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), key = 'fictional-key-not-real'
  await a.update((journal, clock) => { journal.keys.openai = { value: key, at: clock.tick() } })
  await a.sync()
  const b = await nextDevice(cloud)
  assert.equal(b.vault.journal.keys.openai.value, key)
  assert.ok([...cloud.drive.files.values()].every(file => !file.bytes?.includes(key) && !JSON.stringify([file.name, file.appProperties]).includes(key)))
  useDatabase(b.database)
  const { blob } = await b.vault.backup(), copy = await openCopy(blob, PASSWORD)
  assert.deepEqual(copy.journal.keys, {})
  assert.equal(b.vault.journal.keys.openai.value, key, 'making a backup changes nothing here')
  // Removed while b is offline and still working.
  await a.update((journal, clock) => { journal.keys.openai = { value: null, at: clock.tick() } })
  await a.sync()
  await add(b, photo())
  await b.sync(); await a.sync()
  same(a, b)
  assert.equal(b.vault.journal.keys.openai.value, null)
  useDatabase(b.database)
  assert.equal((await openCopy((await b.vault.backup()).blob, PASSWORD)).journal.keys.openai.value, null, 'a removal stays known')
})

test('one small change lists the photos in Drive only once', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud)
  await add(device, photo())
  await device.sync()
  await device.update((journal, clock) => changeLook(journal, clock, listLooks(journal)[0].id, { liked: true }))
  const asked = []
  await device.sync({ cloud: createCloud(cloud.token(), never, (address, options) => { asked.push(new URL(address).searchParams.get('q') ?? ''); return cloud.request(address, options) }) })
  assert.equal(asked.filter(query => query.includes("value='photo'")).length, 1)
  assert.equal(cloud.journals().length, 1)
})
