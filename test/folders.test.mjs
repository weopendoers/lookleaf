// One private OpenDoers folder per account, whichever app made it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseFolder, journalInTrash, moveInto, openFolders, restoreFolders, seesFolder } from '../src/drive/folders.mjs'
import { createCloud, FOLDER } from '../src/drive/cloud.mjs'
import { deleteLook, addLook } from '../src/journal/edit.mjs'
import { blobs, photo } from './fixtures/journal.mjs'
import { firstDevice, never, newDrive, nextDevice } from './fixtures/device.mjs'

const add = (device, picture = photo()) => device.update((journal, clock) => addLook(journal, clock, { photos: [picture] }), blobs(picture))
// A folder made by another app stays hidden (app: false) until it is chosen.
function sibling(cloud, parent) {
  const publisher = parent ?? cloud.drive.create({ name: 'OpenDoers', mimeType: FOLDER }, undefined, false)
  const app = cloud.drive.create({ name: 'Another app', parents: [publisher.id], mimeType: FOLDER }, undefined, false)
  const file = cloud.drive.create({ name: 'backup', parents: [app.id] }, Buffer.from('fictional'), false)
  return { publisher, intact: () => cloud.drive.files.get(file.id) === file && cloud.drive.path(file) === 'OpenDoers/Another app/backup' && !cloud.drive.trashed(file) }
}
const pickFolder = (cloud, id) => async () => { cloud.drive.files.get(id).app = true; return id }
const roots = cloud => cloud.drive.children(cloud.drive.root).map(file => file.id)
const everythingIn = (cloud, id) => [...cloud.journals(), ...cloud.photos()].every(file => cloud.drive.chain(file).at(-1).id === id)

test('an OpenDoers folder that can be seen is used without asking', async () => {
  const cloud = newDrive(), { publisher, intact } = sibling(cloud)
  publisher.app = true
  assert.equal(await seesFolder(cloud.cloud()), true)
  const folders = await openFolders(cloud.cloud(), {}, { mode: 'start' })
  assert.equal(folders.publisher, publisher.id)
  assert.deepEqual(roots(cloud), [publisher.id])
  assert.ok(intact())
})

test('without a visible folder OpenDoers and Lookleaf are made at once', async () => {
  const cloud = newDrive(), { publisher, intact } = sibling(cloud)
  assert.equal(await seesFolder(cloud.cloud()), false)
  const folders = await openFolders(cloud.cloud(), {}, { mode: 'start' })
  assert.notEqual(folders.publisher, publisher.id)
  assert.equal(cloud.drive.path(cloud.drive.files.get(folders.photos)), 'OpenDoers/Lookleaf/Photos')
  assert.ok(intact())
  // A new sign-in or a second device uses the same ones.
  assert.equal(await seesFolder(cloud.cloud()), true)
  assert.deepEqual(await openFolders(cloud.cloud(), {}, { mode: 'start' }), folders)
})

test('choosing a folder writes nothing, and only an own private OpenDoers folder in My Drive counts', async () => {
  const cloud = newDrive(), { publisher } = sibling(cloud)
  const canceled = Object.assign(Error('canceled'), { code: 'FOLDER_CHOICE' })
  const nested = cloud.drive.create({ name: 'OpenDoers', parents: [publisher.id], mimeType: FOLDER }, undefined, false)
  const wrong = cloud.drive.create({ name: 'Holiday', mimeType: FOLDER }, undefined, false), { size } = cloud.drive.files
  await assert.rejects(chooseFolder(cloud.cloud(), async () => { throw canceled }), canceled)
  for (const { id } of [nested, wrong]) await assert.rejects(chooseFolder(cloud.cloud(), pickFolder(cloud, id)), { code: 'FOLDER' })
  cloud.drive.change(publisher, { people: ['someone@example.com'] })
  await assert.rejects(chooseFolder(cloud.cloud(), pickFolder(cloud, publisher.id)), { code: 'FOLDER_SHARED' })
  await assert.rejects(openFolders(cloud.cloud(), {}, { mode: 'start' }), { code: 'FOLDER_SHARED' })
  assert.equal(cloud.drive.files.size, size)
})

test('a first sync stops if the folder is in the Trash, but not for one that was replaced', async () => {
  const cloud = newDrive(), start = () => openFolders(cloud.cloud(), {}, { mode: 'start' }), old = await start()
  cloud.drive.trash(old.app)
  const { size } = cloud.drive.files
  await assert.rejects(start(), error => error.code === 'FOLDER_TRASHED' && error.trashed.join() === old.app)
  assert.equal(cloud.drive.files.size, size)
  const next = await openFolders(cloud.cloud(), {}, { mode: 'create' })
  assert.equal(next.publisher, old.publisher)
  // As if the connection was lost before the last folder.
  cloud.drive.remove(next.photos)
  const again = await start()
  assert.deepEqual([again.app, again.journal], [next.app, next.journal])
})

test('every later write keeps the same parent ID', async () => {
  const cloud = newDrive(), { publisher, intact } = sibling(cloud)
  await chooseFolder(cloud.cloud(), pickFolder(cloud, publisher.id))
  const check = (device, step) => {
    assert.equal(device.folders.publisher, publisher.id, step)
    assert.deepEqual(roots(cloud), [publisher.id], step)
    assert.ok(everythingIn(cloud, publisher.id) && intact(), step)
  }
  const device = await firstDevice(cloud)
  check(device, 'first write')
  const id = await add(device)
  await device.sync()
  check(device, 'next write')
  device.folders = {} // as after connecting again
  await add(device)
  await device.sync()
  check(device, 'after connecting again')
  const other = await nextDevice(cloud)
  await add(other)
  await other.sync()
  check(other, 'second device')
  await device.update((journal, clock) => deleteLook(journal, clock, id))
  await device.sync()
  check(device, 'after deleting')
  // The app's own folder is gone. Its replacement belongs in the same place.
  cloud.drive.remove(device.folders.app)
  await assert.rejects(device.sync(), { code: 'FOLDER_MISSING' })
  device.folders = await openFolders(cloud.cloud(), device.folders, { mode: 'create' })
  await device.sync()
  check(device, 'after making the folder again')
  assert.deepEqual(cloud.drive.children(publisher.id).map(file => file.name).sort(), ['Another app', 'Lookleaf'])
})

test('Lookleaf first: another app can move in and is never touched', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud), { publisher, intact } = sibling(cloud, cloud.drive.find('OpenDoers'))
  await add(device)
  await device.sync()
  assert.equal(device.folders.publisher, publisher.id)
  assert.ok(intact())
  assert.deepEqual(roots(cloud), [publisher.id])
})

test('losing sight of the folder stops writing until it is chosen again', async () => {
  const cloud = newDrive(), { publisher } = sibling(cloud)
  await chooseFolder(cloud.cloud(), pickFolder(cloud, publisher.id))
  const device = await firstDevice(cloud)
  publisher.app = false
  await add(device)
  await assert.rejects(device.sync(), { code: 'FOLDER_ACCESS' })
  await assert.rejects(openFolders(cloud.cloud(), device.folders, { mode: 'create' }), { code: 'FOLDER_ACCESS' })
  await assert.rejects(openFolders(cloud.cloud(), {}, { mode: 'start' }), { code: 'FOLDER_ACCESS' })
  assert.equal(cloud.photos().length, 0)
  const before = { ...device.folders }
  await chooseFolder(cloud.cloud(), pickFolder(cloud, publisher.id))
  await device.sync()
  assert.deepEqual(device.folders, before)
  assert.equal(cloud.photos().length, 1)
})

test('a folder in the wrong place or a second OpenDoers folder stops sync', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud), { publisher, app, photos } = device.folders
  await add(device)
  for (const id of [publisher, app, photos]) {
    const file = cloud.drive.files.get(id), { parent } = file
    const elsewhere = cloud.drive.create({ name: 'Elsewhere', mimeType: FOLDER })
    cloud.drive.change(file, { parent: elsewhere.id })
    await assert.rejects(device.sync(), { code: 'FOLDER_MOVED' })
    // Google usually hides the folder that something was moved to.
    elsewhere.app = false
    await assert.rejects(device.sync(), { code: 'FOLDER_MOVED', folder: id })
    cloud.drive.change(file, { parent })
    cloud.drive.remove(elsewhere.id)
  }
  const second = cloud.drive.create({ name: 'OpenDoers', mimeType: FOLDER })
  await assert.rejects(device.sync(), { code: 'FOLDER_TWICE' })
  assert.equal(cloud.photos().length, 0)
  cloud.drive.trash(second.id)
  await device.sync()
  assert.equal(cloud.photos().length, 1)
})

const alive = (cloud, folders) => ['publisher', 'app', 'journal', 'photos'].every(role => {
  const file = cloud.drive.files.get(folders[role])
  return file && !cloud.drive.trashed(file)
})

test('two devices that set up at once use the same folders', async () => {
  const cloud = newDrive(), setup = () => openFolders(cloud.cloud(), {}, { mode: 'start' })
  const [a, b] = await Promise.all([setup(), setup()])
  assert.deepEqual(a, b)
  assert.ok(alive(cloud, a))
})

test('with a slow Google, setting up at once never removes a folder in use', async () => {
  await Promise.all(Array.from({ length: 60 }, async () => {
    const cloud = newDrive(), wait = () => new Promise(done => setTimeout(done, Math.random() * 12))
    const slow = async (...input) => { await wait(); const reply = await cloud.request(...input); await wait(); return reply }
    const setup = async () => { await wait(); return openFolders(createCloud(cloud.token(), never, slow), {}, { mode: 'start' }) }
    const both = await Promise.all([setup(), setup()])
    for (const folders of both) assert.ok(alive(cloud, folders))
    const [a, b] = await Promise.all(both.map(folders => openFolders(cloud.cloud(), folders)))
    assert.deepEqual(a, b, 'later syncs agree')
  }))
})

test('two devices that each used their own folders agree at the next sync', async () => {
  const cloud = newDrive(), early = cloud.cloud(), late = cloud.cloud()
  const { find } = early, { find: look, createFolder } = late
  let other, made = false
  early.find = async (...input) => {
    const files = await find(...input)
    // The other device works between this answer and the next step.
    if (!other && files.length) await (other = openFolders(late, {}, { mode: 'start' }))
    return files
  }
  // It does not know the first folder either, and its own counts as the older.
  late.find = (...input) => made ? look(...input) : Promise.resolve([])
  late.createFolder = async (...input) => {
    const folder = await createFolder(...input)
    if (!made) cloud.drive.files.get(folder.id).createdTime = '2000-01-01T00:00:00.000Z'
    made = true
    return folder
  }
  const both = [await openFolders(early, {}, { mode: 'start' }), await other]
  for (const folders of both) assert.ok(alive(cloud, folders))
  const [a, b] = await Promise.all(both.map(folders => openFolders(cloud.cloud(), folders)))
  assert.deepEqual(a, b)
})

test('an OpenDoers folder chosen later takes the Lookleaf folder with everything in it', async () => {
  const cloud = newDrive(), { publisher, intact } = sibling(cloud), device = await firstDevice(cloud)
  await add(device)
  await device.sync()
  const before = device.folders
  assert.equal(before.own, true)
  await moveInto(cloud.cloud(), before.app, await chooseFolder(cloud.cloud(), pickFolder(cloud, publisher.id)))
  await add(device)
  await device.sync()
  assert.deepEqual(device.folders, { ...before, publisher: publisher.id, own: false })
  assert.ok(everythingIn(cloud, publisher.id))
  assert.equal(cloud.photos().length, 2)
  assert.ok(intact())
  assert.ok(cloud.drive.files.has(before.publisher), 'the folder it left stays')
})

test('a journal in the Trash is found there and can be put back', async () => {
  const cloud = newDrive(), device = await firstDevice(cloud)
  await add(device)
  await device.sync()
  assert.deepEqual(await journalInTrash(cloud.cloud()), [])
  for (const id of [device.folders.publisher, device.folders.app, device.folders.journal, cloud.journals()[0].id]) {
    cloud.drive.trash(id)
    assert.equal(cloud.journals().length, 0)
    await restoreFolders(cloud.cloud(), await journalInTrash(cloud.cloud()))
    assert.equal(cloud.journals().length, 1)
    assert.equal(cloud.photos().length, 1)
  }
  // Folders alone are no journal.
  const empty = newDrive()
  empty.drive.trash((await openFolders(empty.cloud(), {}, { mode: 'start' })).app)
  assert.deepEqual(await journalInTrash(empty.cloud()), [])
})

test('a lost reply during setup never leads to a second folder', async () => {
  for (const cut of ['before', 'after']) for (let stop = 1; stop <= 14; stop++) {
    const cloud = newDrive(), { api } = cloud.google
    let count = 0
    cloud.google.api = async function (request) {
      const last = ++count === stop
      if (last && cut === 'before') throw Error('lost')
      const result = await api.call(this, request)
      if (last) throw Error('lost')
      return result
    }
    await openFolders(cloud.cloud(), {}, { mode: 'start' }).then(() => {}, error => assert.equal(error.code, 'DRIVE_OFFLINE'))
    cloud.google.api = api
    await openFolders(cloud.cloud(), {}, { mode: 'start' })
    assert.deepEqual([...cloud.drive.files.values()].map(file => file.name).sort(), ['Journal', 'Lookleaf', 'OpenDoers', 'Photos'], cut + ' ' + stop)
  }
})
