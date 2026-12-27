import assert from 'node:assert/strict'
import test from 'node:test'
import { findKey, forgetKey, readKey, saveKey, watchKey } from '../src/journal/keys.mjs'
import { canonical } from '../src/journal/model.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create, openCopy, unlock } from '../src/vault/vault.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { firstDevice, newDrive, nextDevice } from './fixtures/device.mjs'
import { PASSWORD } from './fixtures/journal.mjs'

const KEY = 'sk-fictional-not-a-real-key-000000001', NEXT = 'sk-fictional-not-a-real-key-000000002'
const open = vault => ({ vault, store: createStore(vault) })
const reopen = async app => { app.vault.close(); return open(await unlock(PASSWORD)) }
// Work on one simulated device. Its browser storage has to be the current one.
const on = (device, work) => { useDatabase(device.database); return work(device) }
const stored = database => database.rows('lookleaf-vault', 'state').has('secret/openai')

test('a key is used until the lock unless the person wants it remembered', async () => {
  useDatabase()
  let app = open(await create(PASSWORD))
  assert.equal(await readKey(app), null)
  const before = canonical(app.vault.journal)
  await saveKey(app, ' ' + KEY + '\n')
  assert.deepEqual(await findKey(app), { key: KEY, place: 'lock' })
  assert.equal(canonical(app.vault.journal), before, 'the journal does not know about the key')
  app = await reopen(app)
  assert.equal(await readKey(app), null)
  await saveKey(app, KEY, { remember: true })
  app = await reopen(app)
  assert.deepEqual(await findKey(app), { key: KEY, place: 'device' })
  // Not remembering it any more deletes the copy.
  await saveKey(app, KEY)
  assert.equal((await findKey(app)).place, 'lock')
  app = await reopen(app)
  assert.equal(await readKey(app), null)
  await saveKey(app, NEXT, { remember: true })
  await forgetKey(app)
  assert.equal(await readKey(app), null)
})

test('a locked journal gives no key, not even one from memory', async () => {
  useDatabase()
  const app = open(await create(PASSWORD))
  await saveKey(app, KEY)
  app.vault.close()
  await assert.rejects(readKey(app), { code: 'CLOSED' })
  await assert.rejects(saveKey(app, KEY), { code: 'CLOSED' })
})

test('something that is no key is refused without repeating it', async () => {
  useDatabase()
  const app = open(await create(PASSWORD))
  for (const text of ['', '  ', KEY + ' ' + NEXT, 'x'.repeat(1001), null, undefined]) {
    await assert.rejects(saveKey(app, text), error => error.code === 'KEY' && !error.message.includes('sk-'))
  }
  assert.equal(await readKey(app), null)
})

test('a key stays available until the lock if this device cannot store it', async () => {
  const database = useDatabase(), app = open(await create(PASSWORD))
  database.failNextPut = true
  await assert.rejects(saveKey(app, KEY, { remember: true }), error => error.code === 'FULL' && !error.message.includes('sk-'))
  assert.deepEqual(await findKey(app), { key: KEY, place: 'lock' })
})

test('a synced key works on another device after unlocking and is nowhere readable', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud)
  await on(a, app => saveKey(app, KEY, { remember: true }))
  await a.sync()
  const b = await nextDevice(cloud)
  assert.equal(await on(b, readKey), null, 'a remembered key stays on its device')
  await on(a, app => saveKey(app, KEY, { sync: true }))
  assert.equal(await on(a, app => app.vault.secret('openai')), null, 'one copy is enough')
  await a.sync(); await b.sync()
  assert.deepEqual(await on(b, findKey), { key: KEY, place: 'sync' })
  useDatabase(b.database)
  assert.equal(await readKey(await reopen(b)), KEY)
  for (const file of cloud.drive.files.values()) assert.ok(!file.bytes?.includes('sk-fictional'))
  assert.ok(!JSON.stringify([...b.database.rows('lookleaf-vault', 'state').values()]).includes('sk-fictional'))
})

test('a removal reaches a device that was offline and deletes its own copy too', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud)
  await on(a, app => saveKey(app, KEY, { sync: true }))
  await a.sync()
  const b = await nextDevice(cloud), c = await nextDevice(cloud)
  // Its owner keeps a key only on c, which then stays offline. c's clock runs
  // a day ahead, so everything there looks later than the removal.
  const later = Date.now() + 86_400_000, real = Date.now
  await on(a, app => saveKey(app, KEY, { remember: true }))
  await a.sync(); await b.sync(); await c.sync()
  Date.now = () => later
  try { await on(c, app => saveKey(app, KEY, { remember: true })) } finally { Date.now = real }
  assert.ok(stored(c.database))
  await on(a, app => forgetKey(app, { everywhere: true }))
  await a.sync(); await b.sync()
  assert.equal(await on(b, readKey), null)
  assert.equal(await on(c, readKey), KEY)
  const scope = new AbortController()
  useDatabase(c.database)
  watchKey({ ...c, signal: scope.signal })
  await c.sync()
  assert.equal(await on(c, readKey), null)
  for (let i = 0; i < 100 && await c.vault.secret('openai'); i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(await c.vault.secret('openai'), null, 'the copy is gone, not only unused')
  scope.abort()
  await a.sync()
  assert.equal(await on(a, readKey), null)
})

test('turning sync off keeps the key here and takes it from the other devices', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud)
  await on(a, app => saveKey(app, KEY, { sync: true }))
  await a.sync()
  const b = await nextDevice(cloud)
  await on(a, app => saveKey(app, KEY, { remember: true }))
  await a.sync(); await b.sync(); await a.sync()
  assert.deepEqual(await on(a, findKey), { key: KEY, place: 'device' })
  assert.equal(await on(b, readKey), null)
})

test('what arrives from another device replaces the copy here', async () => {
  const cloud = newDrive(), a = await firstDevice(cloud), b = await nextDevice(cloud)
  await on(b, app => saveKey(app, KEY, { remember: true }))
  await on(a, app => saveKey(app, NEXT, { sync: true }))
  await a.sync(); await b.sync()
  assert.deepEqual(await on(b, findKey), { key: NEXT, place: 'sync' }, 'a synced key replaces an older one here')
  // Typed in after the removal is known here, a key stays.
  await on(a, app => forgetKey(app, { everywhere: true }))
  await a.sync(); await b.sync()
  await on(b, app => saveKey(app, KEY, { remember: true }))
  await b.sync(); await a.sync(); await b.sync()
  assert.deepEqual(await on(b, findKey), { key: KEY, place: 'device' })
  assert.equal(await on(a, readKey), null)
})

test('a copy that was replaced while the journal was closed goes when it opens', async () => {
  useDatabase()
  const app = open(await create(PASSWORD)), scope = new AbortController()
  await saveKey(app, KEY, { remember: true })
  // As if a removal had arrived and the page closed before the copy was deleted.
  await app.store.update((journal, clock) => { journal.keys.openai = { value: null, at: clock.tick() } })
  const again = await reopen(app)
  assert.ok(await again.vault.secret('openai'))
  watchKey({ ...again, signal: scope.signal })
  for (let i = 0; i < 100 && await again.vault.secret('openai'); i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(await again.vault.secret('openai'), null)
  scope.abort()
})

test('a removal in one tab takes the key from the memory of another', async () => {
  useDatabase()
  const one = open(await create(PASSWORD)), two = open(await unlock(PASSWORD)), scope = new AbortController()
  watchKey({ ...two, signal: scope.signal })
  await saveKey(two, KEY)
  await forgetKey(one, { everywhere: true })
  await two.store.refresh()
  assert.equal(await readKey(two), null)
  // A key saved in the other tab later replaces the one in memory.
  await saveKey(two, KEY)
  await one.store.refresh()
  await new Promise(resolve => setTimeout(resolve, 5))
  await saveKey(one, NEXT, { remember: true })
  assert.deepEqual(await findKey(two), { key: NEXT, place: 'device' })
  scope.abort()
})

test('a backup contains no key, and restoring one brings none back', async () => {
  useDatabase()
  let app = open(await create(PASSWORD))
  await saveKey(app, KEY, { sync: true })
  const { blob } = await app.vault.backup()
  const copy = await openCopy(blob, PASSWORD)
  assert.deepEqual(copy.journal.keys, {})
  await saveKey(app, KEY, { remember: true })
  await forgetKey(app, { everywhere: true })
  const later = await openCopy((await app.vault.backup()).blob, PASSWORD)
  assert.equal(later.journal.keys.openai.value, null, 'the removal is part of it')
  useDatabase()
  app = open(await later.install())
  assert.equal(await readKey(app), null)
})
