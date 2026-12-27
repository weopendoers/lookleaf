import assert from 'node:assert/strict'
import test from 'node:test'
import { paidText } from '../src/ai/models.mjs'
import { addLook, setPreference } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { readNumber } from '../src/screens/settings/number-setting.mjs'
import { measureSpace, watchSpace } from '../src/screens/settings/space.mjs'
import { countRequest, readUsageTotals, recordUsage } from '../src/screens/settings/usage.mjs'
import { create } from '../src/vault/vault.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { PASSWORD, blobs, photo } from './fixtures/journal.mjs'

test('a typed number is read strictly', () => {
  const range = { min: 100, max: 1_000_000 }
  for (const [text, value] of [['100', 100], [' 2500 ', 2500], ['2,500', 2500], ['1,000,000', 1_000_000]]) assert.equal(readNumber(text, range), value)
  for (const text of ['', '99', '1000001', '1.5', '-200', '2,50', '1e3', '0x100', 'many', '５００']) assert.equal(readNumber(text, range), undefined, text)
  assert.equal(readNumber(' ', { ...range, optional: true }), null)
})

test('usage adds up per month, and an unknown cost is not zero', async () => {
  useDatabase()
  const vault = await create(PASSWORD), may = new Date(2026, 4, 31, 23, 59), june = new Date(2026, 5, 1)
  assert.equal(await readUsageTotals(vault, may), null)
  await recordUsage(vault, { cost: 0.25 }, may)
  await recordUsage(vault, null, may)
  await Promise.all([recordUsage(vault, { cost: 0.5 }, june), recordUsage(vault, { cost: 1 }, june)])
  assert.deepEqual(await readUsageTotals(vault, june), { month: { requests: 2, unknown: 0, cost: 1.5 }, total: { requests: 4, unknown: 1, cost: 1.75 }, since: '2026-05' })
  assert.deepEqual((await readUsageTotals(vault, new Date(2026, 6, 1))).month, { requests: 0, unknown: 0, cost: 0 })
})

test('a request counts before it is sent and is corrected in its own month', async () => {
  useDatabase()
  const vault = await create(PASSWORD), may = new Date(2026, 4, 31, 23, 59), june = new Date(2026, 5, 1)
  const month = async now => (await readUsageTotals(vault, now))?.month
  const done = await countRequest(vault, may), silent = await countRequest(vault, may)
  assert.deepEqual(await month(may), { requests: 2, unknown: 2, cost: 0 })
  await recordUsage(vault, { cost: 1 }, june)
  await done({ sent: true, usage: { cost: 0.25 } })
  await silent({ sent: true, usage: null })
  assert.deepEqual(await month(may), { requests: 2, unknown: 1, cost: 0.25 })
  assert.deepEqual(await month(june), { requests: 1, unknown: 0, cost: 1 })
  // Several at once, and one that never left this device.
  const july = new Date(2026, 6, 1), many = await Promise.all([1, 2, 3].map(() => countRequest(vault, july)))
  await Promise.all(many.map((count, index) => count({ sent: index < 2, usage: index < 2 ? { cost: 0.5 } : null })))
  assert.deepEqual(await month(july), { requests: 2, unknown: 0, cost: 1 })
  // A journal that is closed cannot count, but nothing fails.
  vault.close()
  await (await countRequest(vault, july))({ sent: true, usage: null })
})

test('one question between two runs of ratings shows in the total', async () => {
  useDatabase()
  const vault = await create(PASSWORD), ask = async cost => (await countRequest(vault))({ sent: true, usage: { cost } })
  for (const cost of [0.0014, 0.0021, 0.0021, 0.0021, 0.0021]) await ask(cost)
  const { month } = await readUsageTotals(vault)
  assert.equal(month.requests, 5)
  assert.deepEqual([0.0063, 0.0021, month.cost].map(paidText), ['$0.006', '$0.002', '$0.010'])
})

test('a request that never left this device leaves no trace', async () => {
  useDatabase()
  const vault = await create(PASSWORD)
  await (await countRequest(vault))({ sent: false, usage: null })
  assert.equal(await readUsageTotals(vault), null)
})

test('the storage limit warns once after adding photos and never stops anyone', async () => {
  useDatabase()
  const vault = await create(PASSWORD), store = createStore(vault), said = [], scope = new AbortController()
  watchSpace({ vault, store, signal: scope.signal, say: text => said.push(text) })
  const quiet = () => new Promise(resolve => setTimeout(resolve, 60))
  const add = async size => { const picture = photo(undefined, size); await store.update((journal, clock) => addLook(journal, clock, { photos: [picture] }), blobs(picture)); await quiet() }
  await add(1000)
  assert.deepEqual(said, [], 'no limit at first')
  await store.update((journal, clock) => setPreference(journal, clock, 'storageLimit', 100))
  await quiet()
  assert.deepEqual(said, [])
  const { size } = vault
  vault.size = async () => 100_000_001 // Storing that much would only make the test slow.
  await add(1000)
  await add(1000)
  assert.equal(said.length, 1)
  assert.match(said[0], /more than your limit of 100 MB\. Nothing is deleted\./)
  assert.equal((await measureSpace({ vault, store })).over, true)
  vault.size = size
  assert.equal((await measureSpace({ vault, store })).over, false)
  scope.abort()
})
