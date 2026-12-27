// Simulated devices that share one simulated Drive.
import { Drive, Google } from '../../browser/drive-bench/drive.mjs'
import { createStore } from '../../src/journal/store.mjs'
import { create, openCopy } from '../../src/vault/vault.mjs'
import { createCloud } from '../../src/drive/cloud.mjs'
import { openFolders } from '../../src/drive/folders.mjs'
import { downloadJournal, journalFiles, listJournals, syncOnce } from '../../src/drive/sync.mjs'
import { setPreference } from '../../src/journal/edit.mjs'
import { memoryDatabase, useDatabase } from './database.mjs'
import { PASSWORD } from './journal.mjs'

// Making a password hard to guess took nine tenths of the time of these tests,
// and more than their limit on a busy machine. vault.test.mjs does it for real.
const { subtle } = crypto, derive = subtle.deriveKey
subtle.deriveKey = (how, ...more) => derive.call(subtle, { ...how, iterations: 1 }, ...more)

export const never = new AbortController().signal
export function newDrive() {
  const drive = new Drive({ email: 'robin.vale@example.com', name: 'Robin Vale' })
  const google = new Google({ drives: [drive], base: 'https://www.googleapis.com' })
  let count = 0
  const token = () => { const value = 'fictional-' + ++count; google.access.set(value, { email: drive.email, expires: Date.now() + 3_600_000 }); return value }
  async function request(address, { method = 'GET', headers = {}, body } = {}) {
    const bytes = body === undefined ? Buffer.alloc(0) : Buffer.from(await new Response(body).arrayBuffer())
    const result = await google.api({ method, url: new URL(address), headers: Object.fromEntries(new Headers(headers)), body: bytes })
    return new Response(result.status === 204 ? null : result.body, result)
  }
  const cloud = (signal = never) => createCloud(token(), signal, request)
  const files = role => [...drive.files.values()].filter(file => file.appProperties?.lookleaf === role && !drive.trashed(file))
  return { drive, google, request, token, cloud, files, journals: () => files('journal-file'), photos: () => files('photo') }
}

function connect(cloudDrive, vault, database) {
  const store = createStore(vault)
  return { vault, store, database, read: {}, folders: {},
    async sync({ setup = false, cloud = cloudDrive.cloud(), ...options } = {}) {
      useDatabase(database)
      this.folders = await openFolders(cloud, this.folders, setup ? { mode: 'start' } : {})
      const report = await syncOnce({ vault, store, cloud, folders: this.folders, read: this.read, signal: never, ...options })
      this.read = report.read
      return report
    },
    update(change, options) { useDatabase(database); return store.update(change, options) } }
}
export async function firstDevice(cloudDrive, { photos = 'ordinary' } = {}) {
  const database = useDatabase(), device = connect(cloudDrive, await create(PASSWORD), database)
  await device.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', photos))
  await device.sync({ setup: true })
  return device
}
export async function nextDevice(cloudDrive) {
  const database = useDatabase(memoryDatabase()), cloud = cloudDrive.cloud()
  const [{ files: [file] }] = await listJournals(cloud)
  const device = connect(cloudDrive, await (await openCopy(await downloadJournal(cloud, file), PASSWORD)).install(), database)
  await device.sync()
  return device
}
export { journalFiles }
