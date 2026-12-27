import assert from 'node:assert/strict'
import test from 'node:test'
import { addLook } from '../src/journal/edit.mjs'
import { canonical } from '../src/journal/model.mjs'
import { blobs, bytesOf, photo } from './fixtures/journal.mjs'
import { firstDevice, newDrive, nextDevice } from './fixtures/device.mjs'

const add = (device, picture, fields = {}) => device.update((journal, clock) => addLook(journal, clock, { note: 'Fictional look', date: '2026-05-01', photos: [picture], ...fields }), blobs(picture))
const same = (a, b) => assert.equal(canonical(a.vault.journal), canonical(b.vault.journal))

test('a lost connection at any request never loses or doubles anything', async () => {
  for (const cut of ['before', 'after']) for (let stop = 1; stop <= 16; stop++) {
    const cloud = newDrive(), device = await firstDevice(cloud), picture = photo()
    await add(device, picture)
    let count = 0
    const { api } = cloud.google
    cloud.google.api = async function (request) {
      count++
      if (count === stop && cut === 'before') throw Error('lost')
      const result = await api.call(this, request)
      if (count === stop) throw Error('lost')
      return result
    }
    await device.sync().then(() => {}, error => assert.equal(error.code, 'DRIVE_OFFLINE'))
    cloud.google.api = api
    await device.sync()
    assert.deepEqual([cloud.journals().length, cloud.photos().length], [1, 1], cut + ' ' + stop)
    const other = await nextDevice(cloud)
    same(device, other)
    assert.deepEqual(await bytesOf(await other.vault.photo(picture.id)), await bytesOf(picture.blob))
  }
})
