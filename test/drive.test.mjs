import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createCloud, FOLDER } from '../src/drive/cloud.mjs'
import { createDrive } from '../src/drive/drive.mjs'
import { openRemote } from '../src/drive/remote.mjs'
import { addLook, listLooks, preference, setPreference } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, openCopy, unlock } from '../src/vault/vault.mjs'
import { PASSWORD, blobs, photo } from './fixtures/journal.mjs'
import { memoryDatabase, useDatabase } from './fixtures/database.mjs'
import { newDrive, nextDevice } from './fixtures/device.mjs'

const failure = code => Object.assign(Error(code), { code })
// Sync plans its next run, so every session ends with its test.
const open = []
afterEach(() => { for (const ctrl of open.splice(0)) ctrl.abort() })
async function session(cloud, options = {}) {
  const database = options.vault ? null : useDatabase(memoryDatabase()), ctrl = new AbortController(), vault = options.vault ?? await create(PASSWORD), store = createStore(vault)
  const connection = (change = {}) => ({ token: cloud.token(), accountId: 'robin', email: 'robin.vale@example.com', expires: Date.now() + 3_600_000, ...change })
  const renewals = []
  open.push(ctrl)
  const start = () => createDrive({ vault, store, signal: ctrl.signal, client: 'fictional', choose: options.choose,
    cloudFor: (token, signal) => createCloud(token, signal, (...input) => cloud.request(...input)),
    renew: async (_, ticket) => { renewals.push(ticket); if (options.renew) return options.renew(ticket); return { connection: connection(), ticket: ticket + '+' } } })
  return { vault, store, database, renewals, connection, start, drive: start(), close: () => ctrl.abort(),
    add: item => store.update((journal, clock) => addLook(journal, clock, { photos: [item] }), blobs(item)) }
}

test('connects, asks for the choices, syncs, and starts by itself next time', async () => {
  const cloud = newDrive(), app = await session(cloud), seen = []
  app.drive.subscribe(state => seen.push(state.status))
  assert.equal(app.drive.state.status, 'off')
  const setup = await app.drive.connect(app.connection(), 'ticket')
  assert.deepEqual([setup.status, setup.found, setup.email], ['setup', 'none', 'robin.vale@example.com'])
  assert.equal(cloud.drive.files.size, 0, 'nothing is created before the choices are made')
  await assert.rejects(app.drive.enable({}), { code: 'SETUP' })
  await app.add(photo())
  await app.drive.enable({ photos: 'ordinary' })
  assert.equal(app.drive.state.status, 'saved')
  assert.ok(seen.includes('syncing'))
  assert.equal(cloud.photos().length, 1)
  const later = app.start()
  await later.start()
  await later.sync()
  assert.equal(later.state.status, 'saved')
  assert.deepEqual(app.renewals, ['ticket'])
})

test('a different account is refused, and turning sync off leaves Drive as it is', async () => {
  const cloud = newDrive(), app = await session(cloud)
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'encrypted' })
  await assert.rejects(app.drive.connect(app.connection({ accountId: 'work' }), 'other'), { code: 'OTHER_ACCOUNT' })
  await app.drive.disconnect()
  assert.equal(app.drive.state.status, 'off')
  assert.equal(cloud.journals().length, 1)
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'off')
  assert.equal(await app.vault.secret('drive-ticket'), null)
})

test('a refused deletion is told, and the next change still syncs by itself', async () => {
  const cloud = newDrive(), app = await session(cloud), { remove } = cloud.drive, seen = []
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary', parent: 'create' })
  app.drive.subscribe(state => seen.push(state.status))
  cloud.drive.remove = () => { throw Object.assign(Error('refused'), { status: 403, reason: 'insufficientFilePermissions' }) }
  await app.add(photo())
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'waiting')
  assert.match(app.drive.state.message, /did not let Lookleaf delete 1 file /)
  assert.ok(seen.includes('saved'), 'screens still look for new photos')
  assert.equal(cloud.photos().length, 1)
  cloud.drive.remove = remove
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'saved')
})

test('an outage waits and recovers. Lost access asks for a new sign-in', async () => {
  let answer = 'DRIVE_OFFLINE'
  const cloud = newDrive(), app = await session(cloud, { renew: async () => { throw failure(answer) } })
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary' })
  cloud.google.faults.offline = true
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'waiting')
  cloud.google.faults.offline = false
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'saved')
  // Google refuses the access early. The saved ticket is tried at once.
  cloud.google.expire()
  await app.drive.sync()
  assert.deepEqual([app.drive.state.status, app.renewals.length], ['waiting', 1])
  answer = 'DRIVE_SIGN_IN'
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'stopped')
  await app.drive.connect(app.connection(), 'fresh')
  assert.equal(app.drive.state.status, 'saved')
})

test('a folder in the Trash can be put back or replaced', async () => {
  const cloud = newDrive(), app = await session(cloud)
  await app.add(photo())
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary' })
  for (const act of [() => app.drive.useFolderFromTrash(), () => app.drive.makeNewFolder()]) {
    cloud.drive.trash(cloud.drive.find('OpenDoers').id)
    await app.drive.sync()
    assert.equal(app.drive.state.code, 'FOLDER_TRASHED')
    await act()
    assert.equal(app.drive.state.status, 'saved')
    assert.deepEqual([cloud.journals().length, cloud.photos().length], [1, 1])
  }
})

test('the first sync goes on by itself after an outage, and tells where it stopped', async () => {
  const cloud = newDrive(), app = await session(cloud)
  assert.equal((await app.drive.connect(app.connection(), 'ticket')).hasFolder, false)
  cloud.google.faults.offline = true
  await app.drive.enable({ photos: 'ordinary' })
  assert.equal(app.drive.state.status, 'waiting')
  cloud.google.faults.offline = false
  await app.drive.sync()
  assert.equal(app.drive.state.status, 'saved')
  assert.equal(cloud.drive.path(cloud.files('app')[0]), 'OpenDoers/Lookleaf')
})

test('connecting again while the folder is in the Trash asks before a new one', async () => {
  for (const act of ['useFolderFromTrash', 'makeNewFolder']) {
    const cloud = newDrive(), app = await session(cloud)
    await app.add(photo())
    await app.drive.connect(app.connection(), 'ticket')
    await app.drive.enable({ photos: 'ordinary' })
    await app.drive.disconnect()
    cloud.drive.trash(cloud.drive.find('OpenDoers').id)
    const { size } = cloud.drive.files
    await app.drive.connect(app.connection(), 'ticket')
    await app.drive.enable({ photos: 'ordinary' })
    assert.equal(app.drive.state.code, 'FOLDER_TRASHED')
    assert.equal(cloud.drive.files.size, size)
    await app.drive[act]()
    assert.equal(app.drive.state.status, 'saved')
    assert.deepEqual([cloud.files('app').length, cloud.photos().length], [1, 1])
  }
})

test('choosing a folder is optional during setup, and gives back a hidden one', async () => {
  const cloud = newDrive(), folder = cloud.drive.create({ name: 'OpenDoers', mimeType: FOLDER }, undefined, false)
  let cancel = true
  const app = await session(cloud, { choose: async () => { if (cancel) throw failure('FOLDER_CHOICE'); folder.app = true; return folder.id } })
  await app.drive.connect(app.connection(), 'ticket')
  await assert.rejects(app.drive.chooseFolder(), { code: 'FOLDER_CHOICE' })
  assert.equal(app.drive.state.status, 'setup')
  cancel = false
  await app.drive.chooseFolder()
  await app.drive.enable({ photos: 'ordinary' })
  assert.equal(app.drive.state.status, 'saved')
  assert.equal(cloud.files('app')[0].parent, folder.id)
  // Google hides it later. Canceling changes nothing, and nothing new is made.
  folder.app = false
  await app.drive.sync()
  assert.equal(app.drive.state.code, 'FOLDER_ACCESS')
  cancel = true
  await assert.rejects(app.drive.chooseFolder(), { code: 'FOLDER_CHOICE' })
  assert.equal(app.drive.state.code, 'FOLDER_ACCESS')
  cancel = false
  await app.drive.chooseFolder()
  assert.equal(app.drive.state.status, 'saved')
  assert.equal(cloud.drive.children(cloud.drive.root).length, 1)
})

test('a different journal in the same Drive is found before anything is written', async () => {
  const cloud = newDrive(), first = await session(cloud)
  await first.drive.connect(first.connection(), 'ticket')
  await first.drive.enable({ photos: 'ordinary' })
  first.close()
  const second = await session(cloud), state = await second.drive.connect(second.connection(), 'ticket')
  assert.deepEqual([state.found, state.journals.length], ['other', 1])
  assert.equal(cloud.journals().length, 1)
  assert.equal(state.hasFolder, true, 'no folder is offered')
  // Keeping them separate leaves the other journal alone.
  await second.drive.enable({ photos: 'ordinary', apart: true })
  assert.equal(cloud.journals().length, 2)
})

// Two devices, each with a journal of its own and a look in it.
async function pair(cloud) {
  const made = []
  for (let count = 0; count < 2; count++) {
    const app = await session(cloud), item = photo()
    await app.add(item)
    made.push({ ...app, item })
  }
  // The smaller ID stays.
  return made.sort((a, b) => a.vault.journalId < b.vault.journalId ? -1 : 1)
}
const at = async (app, work) => { useDatabase(app.database); return work() }

test('a journal that another device started meanwhile is offered before anything is written', async () => {
  const cloud = newDrive(), [one, two] = await pair(cloud)
  // Both look while the Drive is empty.
  for (const app of [one, two]) assert.equal((await at(app, () => app.drive.connect(app.connection(), 'ticket'))).found, 'none')
  await at(two, () => two.drive.enable({ photos: 'ordinary' }))
  assert.equal(two.drive.state.status, 'saved')
  const { size } = cloud.drive.files
  await at(one, () => one.drive.enable({ photos: 'ordinary' }))
  assert.deepEqual([one.drive.state.status, one.drive.state.code, one.drive.state.journals[0].journalId], ['stopped', 'TWO_JOURNALS', two.vault.journalId])
  assert.equal(cloud.drive.files.size, size)
  assert.equal(listLooks(one.store.get()).length, 1)
  // The journal that is already there is not asked anything.
  await at(two, () => two.drive.sync())
  assert.equal(two.drive.state.status, 'saved')
})

test('two first uploads at the same moment end with one journal and every look', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const cloud = newDrive(), both = await pair(cloud), [stays, joins] = both
    for (const app of both) await at(app, () => app.drive.connect(app.connection(), 'ticket'))
    // The first one uploads while the other has looked and not written yet.
    const [first, last] = order.map(index => both[index]), { request } = cloud
    let open = true
    cloud.request = async (address, options) => {
      const response = await request(address, options)
      if (open && String(address).includes('journal-file')) {
        open = false
        await at(first, () => first.drive.enable({ photos: 'ordinary' }))
        assert.equal(first.drive.state.status, 'saved')
        useDatabase(last.database)
      }
      return response
    }
    await at(last, () => last.drive.enable({ photos: 'ordinary' }))
    assert.equal(cloud.journals().length, 2)
    for (const app of both) await at(app, () => app.drive.sync())
    assert.equal(stays.drive.state.status, 'saved')
    assert.deepEqual([joins.drive.state.code, joins.drive.state.journals[0].journalId], ['TWO_JOURNALS', stays.vault.journalId])

    // It asks again after a lock, and writes nothing until there is an answer.
    const again = joins.start()
    await at(joins, async () => { await again.start(); await again.sync() })
    assert.equal(again.state.code, 'TWO_JOURNALS')
    useDatabase(joins.database)
    await assert.rejects(openRemote(await again.cloud(), again.state.journals[0], 'Fictional wrong password'), { code: 'AUTH' })
    assert.equal(cloud.journals().length, 2)

    const copy = await openRemote(await again.cloud(), again.state.journals[0], PASSWORD)
    await again.beforeJoin()
    const joined = await session(cloud, { vault: await joins.vault.joinWith(copy) })
    await joined.drive.start()
    await joined.drive.sync()
    assert.equal(joined.drive.state.status, 'saved')
    await at(stays, () => stays.drive.sync())
    for (const app of [joined, stays]) assert.equal(listLooks(app.store.get()).length, 2)
    assert.deepEqual(new Set([...cloud.journals(), ...cloud.photos()].map(file => file.appProperties.journalId)), new Set([stays.vault.journalId]))
    assert.deepEqual([cloud.journals().length, cloud.photos().length], [1, 2])
    useDatabase(stays.database)
    assert.ok(await stays.vault.photo(joins.item.id), 'the photo is on the other device too')
  }
})

test('two journals can stay apart, and then nobody is asked again', async () => {
  const cloud = newDrive(), [one, two] = await pair(cloud)
  for (const app of [one, two]) await at(app, () => app.drive.connect(app.connection(), 'ticket'))
  await at(one, () => one.drive.enable({ photos: 'ordinary' }))
  await at(two, () => two.drive.enable({ photos: 'encrypted' }))
  assert.equal(two.drive.state.code, 'TWO_JOURNALS')
  await at(two, () => two.drive.keepApart())
  for (const app of [one, two]) {
    await at(app, () => app.drive.sync())
    assert.equal(app.drive.state.status, 'saved')
    assert.equal(listLooks(app.store.get()).length, 1)
  }
  assert.equal(cloud.journals().length, 2)
})

test('the old files stay if a third device added something to them', async () => {
  const cloud = newDrive(), [stays, joins] = await pair(cloud)
  for (const app of [stays, joins]) await at(app, () => app.drive.connect(app.connection(), 'ticket'))
  await at(joins, () => joins.drive.enable({ photos: 'ordinary' }))
  await at(stays, () => stays.drive.enable({ photos: 'ordinary', apart: true }))
  await at(joins, () => joins.drive.sync())
  assert.equal(joins.drive.state.code, 'TWO_JOURNALS')
  useDatabase(joins.database)
  const copy = await openRemote(await joins.drive.cloud(), joins.drive.state.journals[0], PASSWORD)
  await joins.drive.beforeJoin()
  const third = await nextDevice({ ...cloud, cloud: () => ({ ...cloud.cloud(), find: async query => (await cloud.cloud().find(query)).filter(file => (file.appProperties.journalId ?? joins.vault.journalId) === joins.vault.journalId) }) })
  const item = photo()
  await third.update((journal, clock) => addLook(journal, clock, { photos: [item] }), blobs(item))
  await third.sync()
  useDatabase(joins.database)
  const joined = await session(cloud, { vault: await joins.vault.joinWith(copy) })
  await joined.drive.start()
  await joined.drive.sync()
  assert.equal(joined.drive.state.status, 'saved')
  assert.ok(cloud.photos().some(file => file.appProperties.photoId === item.id))
  assert.ok(cloud.journals().some(file => file.appProperties.journalId === third.vault.journalId))
})

test('a change made while syncing is sent as well', async () => {
  const cloud = newDrive(), app = await session(cloud)
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary' })
  const run = app.drive.sync()
  await app.add(photo())
  await app.store.update((journal, clock) => setPreference(journal, clock, 'driveDelete', 'trash'))
  await run
  assert.equal(app.drive.state.status, 'saved')
  assert.equal(cloud.photos().length, listLooks(app.store.get()).length)
})

test('access that ends early is renewed without a new sign-in', async () => {
  const cloud = newDrive(), app = await session(cloud)
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary' })
  cloud.google.expire()
  await app.drive.sync()
  assert.deepEqual([app.drive.state.status, app.renewals], ['saved', ['ticket']])
})

test('turning sync off in one tab ends it in the others and nothing turns it on again', async () => {
  const cloud = newDrive(), first = await session(cloud)
  await first.drive.connect(first.connection(), 'ticket')
  await first.drive.enable({ photos: 'ordinary' })
  const second = await session(cloud, { vault: await unlock(PASSWORD) })
  await second.drive.start()
  await second.drive.sync()
  assert.equal(second.drive.state.status, 'saved')
  await first.drive.disconnect()
  await second.add(photo())
  await second.drive.sync()
  assert.equal(second.drive.state.status, 'off')
  assert.equal(cloud.photos().length, 0)
  assert.deepEqual([await first.vault.secret('drive'), await first.vault.secret('drive-ticket')], [null, null])
})

test('turning sync off while another tab is syncing stops that tab', async () => {
  const cloud = newDrive(), first = await session(cloud)
  await first.drive.connect(first.connection(), 'ticket')
  await first.drive.enable({ photos: 'ordinary' })
  const second = await session(cloud, { vault: await unlock(PASSWORD) })
  await second.drive.start()
  await second.drive.sync()
  await second.add(photo())
  const { api } = cloud.google
  let turned
  cloud.google.api = async function (request) {
    if (request.method === 'POST' && !turned) await (turned = first.drive.disconnect())
    return api.call(this, request)
  }
  await second.drive.sync()
  cloud.google.api = api
  assert.ok(turned)
  assert.equal(second.drive.state.status, 'off')
  assert.equal(await first.vault.secret('drive'), null)
  await second.drive.reread()
  assert.equal(second.drive.state.status, 'off')
})

test('a restored journal keeps the photo choice it already has in Drive', async () => {
  const cloud = newDrive(), first = await session(cloud)
  await first.add(photo())
  const { blob } = await first.vault.backup() // from before Drive
  await first.drive.connect(first.connection(), 'ticket')
  await first.drive.enable({ photos: 'encrypted' })
  first.close()
  useDatabase(memoryDatabase())
  const second = await session(cloud, { vault: await (await openCopy(blob, PASSWORD)).install() })
  const state = await second.drive.connect(second.connection(), 'ticket')
  assert.deepEqual([state.found, state.photos], ['same', 'encrypted'])
  // Even a form that sends its first answer changes nothing.
  await second.drive.enable({ photos: 'ordinary' })
  assert.equal(second.drive.state.status, 'saved')
  assert.equal(preference(second.store.get(), 'drivePhotos'), 'encrypted')
  assert.deepEqual(cloud.photos().map(file => file.mimeType), ['application/octet-stream'])
})

test('a change made offline is not shown as synced', async t => {
  const cloud = newDrive(), app = await session(cloud)
  await app.drive.connect(app.connection(), 'ticket')
  await app.drive.enable({ photos: 'ordinary' })
  assert.equal(app.drive.state.status, 'saved')
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false, locks: navigator.locks } })
  t.after(() => Object.defineProperty(globalThis, 'navigator', before))
  await app.add(photo())
  assert.equal(app.drive.state.status, 'waiting')
  assert.match(app.drive.state.message, /offline/)
  Object.defineProperty(globalThis, 'navigator', before)
  await app.drive.sync()
  assert.deepEqual([app.drive.state.status, cloud.photos().length], ['saved', 1])
})
