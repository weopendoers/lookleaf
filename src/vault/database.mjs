// The encrypted journal in this browser. 'state' holds the header, this
// device's own encrypted settings and the optional device unlock. 'photos'
// holds one encrypted object per photo under <journal>/look/<photo>, a small
// copy of it for lists under <journal>/small/<photo>, and others under
// <journal>/chat/<conversation>/<photo> or <journal>/draft/<kind>/<photo>.
import { VAULT_DATABASE } from '../names.mjs'
import { failure } from '../journal/model.mjs'

const storage = () => failure('STORAGE', 'This browser could not save or read the journal. Check its free space and privacy settings.')
export const HEADER = 'header', DEVICE_UNLOCK = 'device-unlock', SECRET = 'secret/', DRAFT = 'draft/'

function connect() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(storage())
    const request = indexedDB.open(VAULT_DATABASE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state')
      request.result.createObjectStore('photos')
    }
    request.onerror = () => reject(storage())
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

// Safari on iPhone can end a connection while the app is in the background.
// Then link is dead for good, and transact() makes a new one.
export async function openDatabase() {
  return { link: await connect(), closed: false, close() { this.closed = true; this.link.close() } }
}
async function reconnect(db) {
  if (db.closed) throw storage()
  const link = await connect()
  if (db.closed) { link.close(); throw storage() }
  db.link = link
}

// Run one transaction. visit starts requests and may return one, whose result
// is returned. Throwing inside visit or a callback given to it aborts everything.
export async function transact(db, stores, mode, visit) {
  let tx
  const begin = () => { tx = db.link.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined) }
  try { begin() }
  catch {
    await reconnect(db)
    try { begin() } catch { throw storage() }
  }
  let problem, result
  const guard = work => event => {
    try { return work(event) }
    catch (error) { problem = error; try { tx.abort() } catch { /* Already ended. */ } }
  }
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onabort = () => reject(problem ?? (tx.error?.name === 'QuotaExceededError' ?
      failure('FULL', 'This device is out of space for Lookleaf. Nothing was changed. Free up space and try again.') : storage()))
  })
  guard(() => { result = visit(tx, guard) })()
  await done
  return result && 'result' in Object(result) ? result.result : result
}

export const readState = (db, name) => transact(db, ['state'], 'readonly', tx => tx.objectStore('state').get(name))
export const lookKey = (journalId, id) => journalId + '/look/' + id
export const smallKey = (journalId, id) => journalId + '/small/' + id
export const chatKey = (journalId, conversation, id) => journalId + '/chat/' + conversation + '/' + id
export const draftKey = (journalId, kind, id) => journalId + '/draft/' + kind + '/' + id
// Keys that start with a prefix. IDs contain only characters below '~'.
export const under = prefix => IDBKeyRange.bound(prefix, prefix + '~')
