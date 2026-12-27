import assert from 'node:assert/strict'
import test from 'node:test'
import { addLook, deleteLook, preference, setPreference } from '../src/journal/edit.mjs'
import { canonical } from '../src/journal/model.mjs'
import { blobs, photo, writeNote } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'
import { firstDevice, newDrive, nextDevice } from './fixtures/device.mjs'

const add = (device, picture, fields = {}) => device.update((journal, clock) => addLook(journal, clock, { note: 'Fictional look', date: '2026-05-01', photos: [picture], ...fields }), blobs(picture))
const same = (a, b) => assert.equal(canonical(a.vault.journal), canonical(b.vault.journal))

// Three devices edit and sync in any order, with lost requests in between.
test('random work on three devices always ends the same everywhere', async () => {
  for (let run = 1; run <= 12; run++) {
    let seed = run * 7919
    const random = max => { seed = seed * 1103515245 + 12345 & 0x7fffffff; return (seed >> 8) % max }
    const cloud = newDrive(), devices = [await firstDevice(cloud)]
    devices.push(await nextDevice(cloud), await nextDevice(cloud))
    const { api } = cloud.google
    for (let step = 0; step < 30; step++) {
      const device = devices[random(3)], ids = Object.keys(device.vault.journal.looks), id = ids[random(ids.length || 1)]
      const action = random(8)
      if (action < 2) await add(device, photo('photo ' + run + ' ' + step))
      else if (action === 2 && id) await device.update((journal, clock) => deleteLook(journal, clock, id))
      else if (action === 3 && id) await device.update((journal, clock) => writeNote(journal, clock, id, 'Note ' + random(3), { liked: Boolean(random(2)) }))
      else if (action === 4) await device.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', ['ordinary', 'encrypted'][random(2)]))
      else {
        let left = random(3) ? Infinity : random(12)
        const after = random(2)
        cloud.google.api = async function (request) {
          if (left-- === 0) { if (after) await api.call(this, request); throw Error('lost') }
          return api.call(this, request)
        }
        await device.sync().catch(error => { if (error.code !== 'DRIVE_OFFLINE') throw error })
        cloud.google.api = api
      }
    }
    for (let round = 0; round < 3; round++) for (const device of devices) await device.sync()
    const [a, b, c] = devices
    same(a, b); same(b, c)
    const journal = a.vault.journal, photos = Object.values(journal.looks).flatMap(look => Object.keys(look.photos)).sort()
    assert.equal(cloud.journals().length, 1, 'run ' + run)
    assert.deepEqual(cloud.photos().map(file => file.appProperties.photoId).sort(), photos, 'run ' + run)
    const kind = preference(journal, 'drivePhotos') === 'ordinary' ? 'image/jpeg' : 'application/octet-stream'
    assert.ok(cloud.photos().every(file => file.mimeType === kind))
    for (const device of devices) {
      useDatabase(device.database)
      assert.deepEqual([...await device.vault.storedPhotos()].sort(), photos)
    }
  }
})

test('devices that sync at the same moment still agree', async () => {
  const pause = () => new Promise(resolve => setTimeout(resolve, Math.random() * 3))
  for (let run = 0; run < 8; run++) {
    const cloud = newDrive(), devices = [await firstDevice(cloud)], made = new Set(), gone = new Set()
    devices.push(await nextDevice(cloud), await nextDevice(cloud))
    const { api } = cloud.google
    cloud.google.api = async function (request) { await pause(); const result = await api.call(this, request); await pause(); return result }
    for (let round = 0; round < 4; round++) {
      for (const device of devices) {
        made.add(await add(device, photo()))
        const ids = Object.keys(device.vault.journal.looks), id = ids[Math.random() * ids.length | 0]
        if (Math.random() < 0.3) { gone.add(id); await device.update((journal, clock) => deleteLook(journal, clock, id)) }
        else await device.update((journal, clock) => writeNote(journal, clock, id, 'Note ' + (Math.random() * 3 | 0)))
        if (Math.random() < 0.4) await device.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', ['ordinary', 'encrypted'][Math.random() * 2 | 0]))
      }
      await Promise.all(devices.map(device => device.sync()))
    }
    cloud.google.api = api
    for (let round = 0; round < 3; round++) for (const device of devices) await device.sync()
    const looks = [...made].filter(id => !gone.has(id)).sort()
    for (const device of devices) {
      same(device, devices[0])
      assert.deepEqual(Object.keys(device.vault.journal.looks).sort(), looks)
      assert.equal((await device.vault.storedPhotos()).size, looks.length)
    }
    assert.deepEqual([cloud.photos().length, cloud.journals().length], [looks.length, 1])
  }
})
