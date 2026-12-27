import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import test from 'node:test'
import { pack, unpack } from '../src/vault/pack.mjs'
import { newKey, newJournalId, makeKeyslot, seal } from '../src/vault/crypto.mjs'
import { openFile, writeFile } from '../src/vault/file.mjs'
import { createClock } from '../src/journal/clock.mjs'
import { emptyJournal } from '../src/journal/model.mjs'
import { PASSWORD, device } from './fixtures/journal.mjs'

test('packed text comes back exactly and is much smaller', async () => {
  const value = { notes: Array.from({ length: 500 }, (_, i) => 'Linen shirt, café, 亚麻衬衫 👗 ' + i) }, bytes = await pack(value)
  assert.deepEqual(await unpack(bytes), value)
  assert.ok(bytes.byteLength < JSON.stringify(value).length / 4)
})

test('damaged, cut and foreign bytes are refused', async () => {
  const bytes = new Uint8Array(await pack({ note: 'Fictional note '.repeat(50) }))
  const changed = bytes.slice()
  changed[20] ^= 0xff
  for (const wrong of [changed, bytes.slice(0, -5), new Uint8Array([...bytes, 1, 2, 3]), new TextEncoder().encode('{}'), new Uint8Array(), gzipSync('not JSON'), gzipSync(Buffer.from([0xff, 0xfe]))]) {
    await assert.rejects(unpack(wrong))
  }
})

test('a small file cannot unpack without limit, and too much text is not packed', async () => {
  const bomb = gzipSync(Buffer.alloc(200 * 1024 * 1024, 32))
  assert.ok(bomb.length < 250_000)
  await assert.rejects(unpack(bomb), RangeError)
  await assert.rejects(pack({ text: 'x'.repeat(100) }, 50), { code: 'TOO_LARGE' })
})

test('a file that unpacks to too much is reported as damaged', async () => {
  const key = await newKey(), journalId = newJournalId(), keyslot = await makeKeyslot(key, PASSWORD, journalId), clock = createClock(device(1))
  const { blob, revision } = await writeFile(key, { journalId, keyslot }, emptyJournal(keyslot, clock.tick()))
  assert.equal((await openFile(blob, PASSWORD)).journalId, journalId)
  // The same file with other content, made by someone who has the key.
  const start = new Uint8Array(await blob.slice(0, 12).arrayBuffer()), size = new DataView(start.buffer).getUint32(8), header = JSON.parse(await blob.slice(12, 12 + size).text())
  const sealed = await seal(key, 'file/' + journalId + '/' + revision, gzipSync(Buffer.alloc(70 * 1024 * 1024, 32)))
  const text = new TextEncoder().encode(JSON.stringify({ ...header, manifest: sealed.size })), length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, text.length)
  await assert.rejects(openFile(new Blob([start.slice(0, 8), length, text, sealed]), PASSWORD), { code: 'CORRUPT' })
})
