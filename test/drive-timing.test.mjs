// When sync runs by itself, with a clock that the test moves.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { createCloud } from '../src/drive/cloud.mjs'
import { createDrive } from '../src/drive/drive.mjs'
import { addLook, listLooks } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, unlock } from '../src/vault/vault.mjs'
import { PASSWORD, blobs, photo } from './fixtures/journal.mjs'
import { memoryDatabase, useDatabase } from './fixtures/database.mjs'
import { newDrive, nextDevice } from './fixtures/device.mjs'

const real = setTimeout, rest = ms => new Promise(resolve => real(resolve, ms))
let page, ctrl
beforeEach(() => {
  page = globalThis.document = Object.assign(new EventTarget(), { hidden: false })
  ctrl = new AbortController()
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
})
afterEach(() => { ctrl.abort(); mock.timers.reset(); delete globalThis.document })
const show = hidden => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')) }
async function until(check) { for (let count = 0; !check(); count++) { if (count > 400) throw Error('This did not happen'); await rest(5) } }

// A device with a journal in Drive, past the first minutes, and the requests it makes.
async function open() {
  const cloud = newDrive(), database = useDatabase(memoryDatabase()), vault = await create(PASSWORD), store = createStore(vault), requests = [], seen = []
  const drive = createDrive({ vault, store, signal: ctrl.signal, client: 'fictional',
    cloudFor: (token, signal) => createCloud(token, signal, (address, options = {}) => { requests.push(options.method ?? 'GET'); return cloud.request(address, options) }) })
  await drive.connect({ token: cloud.token(), accountId: 'robin', email: 'robin.vale@example.com', expires: Date.now() + 3_600_000 }, 'ticket')
  await drive.enable({ photos: 'ordinary' })
  mock.timers.setTime(Date.now() + 121_000)
  await drive.sync()
  drive.subscribe(state => seen.push(state.status))
  requests.length = 0
  return { cloud, database, vault, store, drive, requests, seen,
    add: item => store.update((journal, clock) => addLook(journal, clock, { photos: [item] }), blobs(item)) }
}

test('a look from another device appears within seconds, and quiet checks cost one request', async () => {
  const app = await open()
  for (let count = 1; count <= 3; count++) {
    mock.timers.tick(15_000)
    await until(() => app.requests.length === count)
    await rest(20)
  }
  assert.deepEqual([app.requests, app.seen], [['GET', 'GET', 'GET'], []], 'nothing moves on the screen')
  const other = await nextDevice(app.cloud), item = photo()
  await other.update((journal, clock) => addLook(journal, clock, { photos: [item] }), blobs(item))
  await other.sync()
  useDatabase(app.database)
  mock.timers.tick(15_000)
  await until(() => app.seen.at(-1) === 'saved')
  assert.equal(listLooks(app.store.get()).length, 1)
  assert.equal(app.drive.state.waiting, 0)
})

test('a photo that arrives after its journal follows soon', async () => {
  const app = await open(), other = await nextDevice(app.cloud), item = photo()
  await other.update((journal, clock) => addLook(journal, clock, { photos: [item] }), blobs(item))
  await other.sync()
  const [file] = app.cloud.photos()
  app.cloud.drive.files.delete(file.id)
  useDatabase(app.database)
  mock.timers.tick(15_000)
  await until(() => app.drive.state.waiting === 1)
  await rest(20)
  app.cloud.drive.files.set(file.id, file)
  mock.timers.tick(15_000)
  await until(() => app.drive.state.status === 'saved' && app.drive.state.waiting === 0)
  assert.ok((await app.vault.storedPhotos()).has(item.id))
})

test('leaving the app right after saving sends the look at once', async () => {
  const app = await open()
  await app.add(photo())
  show(true)
  await until(() => app.cloud.photos().length === 1 && app.drive.state.status === 'saved')
  await rest(20)
  app.requests.length = 0
  show(false)
  show(true)
  mock.timers.tick(60_000)
  await rest(50)
  assert.deepEqual(app.requests, [], 'nothing runs while the app is not on screen')
})

test('two windows of one browser both keep up', async () => {
  const app = await open(), seen = []
  const vault = await unlock(PASSWORD), two = createDrive({ vault, store: createStore(vault), signal: ctrl.signal, client: 'fictional',
    renew: async () => ({ connection: { token: app.cloud.token(), accountId: 'robin', email: 'robin.vale@example.com', expires: Date.now() + 3_600_000 }, ticket: 'ticket' }),
    cloudFor: (token, signal) => createCloud(token, signal, (...input) => app.cloud.request(...input)) })
  mock.timers.tick(7_000)
  await rest(20)
  await two.start()
  await until(() => two.state.status === 'saved')
  two.subscribe(state => seen.push(state.status))
  for (let count = 0; count < 80; count++) { mock.timers.tick(5_000); await rest(20) }
  for (const states of [app.seen, seen]) assert.ok(states.includes('saved'), 'each has a full run of its own within five minutes')
})

test('what could not be sent goes out when the app is left', async () => {
  const app = await open()
  app.cloud.google.faults.offline = true
  await app.add(photo())
  mock.timers.tick(2_500)
  await until(() => app.drive.state.status === 'waiting')
  await rest(20)
  app.cloud.google.faults.offline = false
  show(true)
  await until(() => app.cloud.photos().length === 1)
})
