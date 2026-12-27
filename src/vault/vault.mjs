// Opens, saves and closes the one journal in this browser.
// Nothing outside src/vault touches its database or its keys.
import { LOCKS } from '../names.mjs'
import { allPhotos } from '../journal/edit.mjs'
import { createClock, latestStamp, newDevice } from '../journal/clock.mjs'
import { emptyJournal, failure } from '../journal/model.mjs'
import { clearCopies, copyInto } from './combine.mjs'
import { JPEG, chatContext, lookContext, smallContext } from './contexts.mjs'
import { lockedCopy, makeKeyslot, newJournalId, newKey, openKeyslot, openPass, seal, sha256, unseal } from './crypto.mjs'
import { DEVICE_UNLOCK, HEADER, chatKey, lookKey, openDatabase, readState, smallKey, transact, under } from './database.mjs'
import { createDrafts, dropDraft } from './drafts.mjs'
import { openFile, readFile, readHeader, writeFile } from './file.mjs'
import { chatPhotos, conflict, prepareHeader, prunePhotos, readJournal } from './header.mjs'
import { openDevice, protectDevice } from './passkey.mjs'
import { createSecrets } from './secrets.mjs'

const missing = () => failure('MISSING', 'This browser has no journal yet.')
const ATTEMPTS = 20
const setup = work => globalThis.navigator?.locks ? navigator.locks.request(LOCKS.setup, work) : work()

async function openVault(db, header, exportable, journal) {
  const { journalId } = header
  const { key, pass } = await lockedCopy(exportable, journalId)
  journal ??= await readJournal(key, header)
  let open = true
  const damagedPhotos = new Set() // found unreadable here since opening
  const lifetime = new AbortController()
  function check() { if (!open) throw failure('CLOSED', 'The journal is locked.') }
  async function guarded(work) {
    check()
    const result = await work()
    check()
    return result
  }

  // Write a new journal state, but only over the one it was made from. base is
  // the header from when the change started, not from now: another save in this
  // tab can finish while this one is encrypting.
  async function commit(next, base, extra = () => {}) {
    const saved = { ...await guarded(() => prepareHeader(key, journalId, next)), device: header.device }
    await transact(db, ['state', 'photos'], 'readwrite', (tx, guard) => {
      const state = tx.objectStore('state'), current = state.get(HEADER)
      current.onsuccess = guard(() => {
        check()
        if (current.result?.revision !== base.revision || current.result.journalId !== journalId) throw conflict()
        state.put(saved, HEADER)
        extra(tx, guard)
        prunePhotos(tx, guard, journalId, next)
      })
    })
    if (!open) return
    header = saved
    journal = next
  }

  const rows = (visit, mode = 'readonly') => transact(db, ['photos'], mode, tx => visit(tx.objectStore('photos')))
  async function openPhoto(sealed, context) {
    if (!sealed) return null
    try { return new Blob([await unseal(key, context, sealed)], { type: JPEG }) }
    catch { throw failure('CORRUPT_PHOTO', 'This photo is damaged on this device.') }
  }
  const described = id => allPhotos(journal).find(photo => photo.id === id)
  async function put(id, sealed) {
    check()
    // A look can be deleted while its photo is on the way.
    if (!described(id)) return false
    await rows(photos => { photos.put(sealed, lookKey(journalId, id)) }, 'readwrite')
    damagedPhotos.delete(id)
    return true
  }
  // The key, exportable for a moment, after a new check of who is asking.
  const proveOwner = password => openKeyslot(header.keyslot, password, journalId)
  // A look's photo with its ciphertext, or null if it is not here.
  async function readPhoto(id) {
    const sealed = await guarded(() => rows(photos => photos.get(lookKey(journalId, id))))
    try { return sealed ? { sealed, plain: await openPhoto(sealed, lookContext(journalId, id)) } : null }
    catch (error) { damagedPhotos.add(id); throw error }
  }

  // This device's own encrypted values. Every write gets a new revision, so
  // that a change made meanwhile in another tab is noticed.
  const own = name => guarded(() => readState(db, name))
  // Put or delete rows if this is still the journal here and check agrees.
  const writeOwn = (stores, visit) => transact(db, stores, 'readwrite', (tx, guard) => {
    const current = tx.objectStore('state').get(HEADER)
    current.onsuccess = guard(() => {
      check()
      if (current.result?.journalId !== journalId) throw conflict()
      visit(tx, guard)
    })
  })
  const inner = { db, key, journalId, check, guarded, rows, own, writeOwn, openPhoto }

  async function refresh() {
    for (;;) {
      const before = header, current = await guarded(() => readState(db, HEADER))
      if (current?.journalId !== journalId) throw failure('REPLACED', 'This browser now holds another journal. Open it again.')
      if (current.revision === header.revision) return
      const latest = await guarded(() => readJournal(key, current))
      if (header !== before) continue // Saved here in the meantime. Look again.
      header = current
      journal = latest
      return
    }
  }

  return {
    get journal() { return journal },
    get journalId() { return journalId },
    get revision() { return header.revision },
    get device() { return header.device },
    get reloadPass() { return open ? pass : null },

    // next must be made from the journal as it is right now. photos: Map of
    // photo ID to JPEG for every photo that is new in a look. chatPhotos and
    // clearDraft: see store.update. All of it is saved, or nothing.
    async save(next, { photos = new Map(), chatPhotos: asked = [], clearDraft } = {}) {
      check()
      const base = header, known = new Set(allPhotos(journal).map(photo => photo.id)), sealed = new Map()
      for (const { id, size, sha256: digest } of allPhotos(next)) {
        const blob = photos.get(id)
        if (!blob) continue
        if (known.has(id)) throw failure('INVALID_PHOTO', 'A changed photo needs a new ID.')
        if (blob.type !== JPEG || blob.size !== size || await sha256(blob) !== digest) throw failure('INVALID_PHOTO', 'The photo does not match its description.')
        sealed.set(lookKey(journalId, id), await seal(key, lookContext(journalId, id), await blob.arrayBuffer()))
      }
      if (sealed.size !== photos.size) throw failure('INVALID_PHOTO', 'A photo has no place in the journal.')
      const named = chatPhotos(next)
      for (const { conversation, id, blob } of asked) {
        if (!named.has(conversation + '/' + id)) throw failure('INVALID_PHOTO', 'A photo has no place in the conversation.')
        if (blob?.type !== JPEG) throw failure('INVALID_PHOTO', 'This photo cannot be kept.')
        sealed.set(chatKey(journalId, conversation, id), await seal(key, chatContext(journalId, conversation, id), await blob.arrayBuffer()))
      }
      await commit(next, base, (tx, guard) => {
        for (const [name, blob] of sealed) tx.objectStore('photos').put(blob, name)
        if (clearDraft) dropDraft(tx, guard, journalId, clearDraft)
      })
    },
    // Take in what another tab saved.
    refresh,

    // Photos of looks. null means the photo is not on this device yet.
    photo: async id => (await readPhoto(id))?.plain ?? null,
    // A small copy of a look's photo, for lists. It is only on this device. null
    // means there is none that can be read. Then make one and keep it.
    async smallPhoto(id) {
      const sealed = await guarded(() => rows(photos => photos.get(smallKey(journalId, id))))
      return openPhoto(sealed, smallContext(journalId, id)).catch(() => null)
    },
    async keepSmallPhoto(id, blob) {
      if (blob?.type !== JPEG) throw failure('INVALID_PHOTO', 'This photo cannot be kept.')
      const sealed = await seal(key, smallContext(journalId, id), await blob.arrayBuffer())
      // Its photo can be deleted meanwhile, here or in another tab.
      await writeOwn(['photos', 'state'], tx => {
        const photos = tx.objectStore('photos'), full = photos.getKey(lookKey(journalId, id))
        full.onsuccess = () => { if (full.result) photos.put(sealed, smallKey(journalId, id)) }
      })
    },
    // A photo found damaged counts as missing, so that sync fetches it again.
    async storedPhotos() {
      const prefix = lookKey(journalId, '')
      return new Set((await guarded(() => rows(photos => photos.getAllKeys(under(prefix))))).map(name => name.slice(prefix.length)).filter(id => !damagedPhotos.has(id)))
    },
    // Ciphertext for an encrypted copy in Drive or in a backup. It is opened
    // first, because a damaged copy must never replace a good one.
    sealedPhoto: async id => (await readPhoto(id))?.sealed ?? null,
    async isSealedPhoto(id, sealed) {
      const photo = described(id)
      try { return !photo || await sha256(await openPhoto(sealed, lookContext(journalId, id))) === photo.sha256 }
      catch (error) { if (error.code !== 'CORRUPT_PHOTO') throw error; return false }
    },
    async addSealedPhoto(id, sealed) {
      if (!await this.isSealedPhoto(id, sealed)) throw failure('CORRUPT_PHOTO', 'A photo in Drive is damaged.')
      return put(id, sealed)
    },
    async addPhoto(id, blob) {
      const photo = described(id)
      if (photo && await sha256(blob) !== photo.sha256) throw failure('CORRUPT_PHOTO', 'A photo in Drive is damaged.')
      return put(id, await seal(key, lookContext(journalId, id), await blob.arrayBuffer()))
    },

    // Photos that were only asked about. They stay on this device, are never
    // part of a backup or of sync, and go when their message goes. Save them
    // with store.update(change, {chatPhotos}).
    chatPhoto: (conversation, id) => guarded(() => rows(photos => photos.get(chatKey(journalId, conversation, id)))
      .then(sealed => openPhoto(sealed, chatContext(journalId, conversation, id)))),

    ...createSecrets(inner),
    ...createDrafts(inner),

    // How much room the journal takes here, in bytes.
    async size() {
      let bytes = header.manifest.size
      await guarded(() => transact(db, ['photos'], 'readonly', (tx, guard) => {
        const cursor = tx.objectStore('photos').openCursor()
        cursor.onsuccess = guard(() => {
          if (!cursor.result) return
          bytes += cursor.result.value.size
          cursor.result.continue()
        })
      }))
      return bytes
    },

    // A backup of everything that can be read. Photos stay on disk until the
    // browser writes the file. absent: photos that are not on this device.
    // damaged: photos that cannot be read here. Neither is in the file.
    async backup() {
      // A synced AI key is not part of a file that people pass around. That it was
      // removed everywhere (null) is, so that an old device learns it.
      const base = header, source = { ...journal, keys: Object.fromEntries(Object.entries(journal.keys).filter(([, { value }]) => value === null)) }, photos = []
      let absent = 0, damaged = 0
      for (const { id, size } of allPhotos(source)) {
        try {
          const sealed = await this.sealedPhoto(id)
          if (sealed) photos.push({ id, size, sealed })
          else absent++
        } catch (error) {
          if (error.code !== 'CORRUPT_PHOTO') throw error
          damaged++
        }
      }
      const { blob } = await guarded(() => writeFile(key, base, source, photos))
      return { blob, photos: photos.length, absent, damaged }
    },
    // The journal without photos, for Drive.
    driveFile: () => guarded(() => writeFile(key, header, journal)),
    async readDriveFile(blob) {
      const file = await readHeader(blob)
      if (file.journalId !== journalId) throw failure('OTHER_JOURNAL', 'This file belongs to another journal.')
      return (await guarded(() => readFile(blob, key, file))).journal
    },

    async changePassword({ password, next }) {
      check()
      const { at } = journal.access, exportable = await proveOwner(password)
      const keyslot = await makeKeyslot(exportable, next, journalId)
      // A look or a sync can be saved meanwhile. Then do it again on top.
      for (let attempt = 0; ; attempt++) {
        check()
        if (journal.access.at !== at) throw failure('PASSWORD', 'The password was changed somewhere else a moment ago. Try again.')
        const clock = createClock(header.device, latestStamp(journal))
        try { return await commit({ ...journal, access: { keyslot, at: clock.tick() } }, header) }
        catch (error) {
          if (error.code !== 'CONFLICT' || attempt >= ATTEMPTS) throw error
          await refresh()
        }
      }
    },

    hasDeviceUnlock: async () => Boolean((await guarded(() => readState(db, DEVICE_UNLOCK)))?.wrapped),
    async enableDeviceUnlock(password, signal) {
      const exportable = await proveOwner(password)
      const operation = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
      const bytes = new Uint8Array(await crypto.subtle.exportKey('raw', exportable))
      let record
      try { record = await protectDevice(journalId, bytes, operation) }
      finally { bytes.fill(0) }
      check()
      await transact(db, ['state'], 'readwrite', tx => { tx.objectStore('state').put(record, DEVICE_UNLOCK) })
    },
    removeDeviceUnlock: () => guarded(() => transact(db, ['state'], 'readwrite', tx => { tx.objectStore('state').delete(DEVICE_UNLOCK) })),

    // Combine with another journal. Returns the new vault. This one is closed. If
    // something is saved here meanwhile, it starts over. If it fails, nothing changed.
    async joinWith(other) {
      check()
      if (other.journalId === journalId) throw failure('SAME_JOURNAL', 'This is already the same journal.')
      for (let attempt = 0; ; attempt++) {
        try {
          const joined = await copyInto(other, inner, header, journal)
          this.close()
          return openVault(await openDatabase(), joined.header, other.key, joined.journal)
        } catch (error) {
          if (error.code === 'CONFLICT' && attempt < ATTEMPTS) { await refresh(); continue }
          await clearCopies(inner, other.journalId).catch(() => {}) // The next save does it too.
          throw error.code === 'CONFLICT' ? failure('BUSY', 'Your journal kept changing. Nothing was combined. Try again in a moment.') : error
        }
      }
    },

    close() {
      open = false
      journal = null
      lifetime.abort()
      db.close()
    },
  }
}

async function withDatabase(work) {
  const db = await openDatabase()
  try { return await work(db) }
  catch (error) { db.close(); throw error }
}
async function savedHeader(db) {
  const header = await readState(db, HEADER)
  if (!header) throw missing()
  if (header.format > 1) throw failure('NEWER_FORMAT', 'This journal was saved by a newer version of Lookleaf. Update the app first.')
  return header
}

export const exists = () => withDatabase(async db => {
  const header = await readState(db, HEADER)
  db.close()
  return Boolean(header)
})

// Put a first journal into this browser. fill adds its photos before anyone
// can see the header, so an interrupted restore leaves nothing half open.
function install(journalId, exportable, journal, fill = async () => {}) {
  return setup(() => withDatabase(async db => {
    const taken = () => failure('EXISTS', 'This browser already has a journal.')
    if (await readState(db, HEADER)) throw taken()
    await transact(db, ['state', 'photos'], 'readwrite', tx => { tx.objectStore('state').clear(); tx.objectStore('photos').clear() })
    await fill(db)
    const header = { ...await prepareHeader(exportable, journalId, journal), device: newDevice() }
    await transact(db, ['state'], 'readwrite', (tx, guard) => {
      const state = tx.objectStore('state'), current = state.get(HEADER)
      current.onsuccess = guard(() => {
        if (current.result) throw taken()
        state.put(header, HEADER)
      })
    })
    return openVault(db, header, exportable, journal)
  }))
}

export async function create(password) {
  const journalId = newJournalId(), key = await newKey()
  const keyslot = await makeKeyslot(key, password, journalId)
  return install(journalId, key, emptyJournal(keyslot, createClock(newDevice()).tick()))
}

export const unlock = password => withDatabase(async db => {
  const header = await savedHeader(db)
  return openVault(db, header, await openKeyslot(header.keyslot, password, header.journalId))
})

export const hasDeviceUnlock = () => withDatabase(async db => {
  const record = await readState(db, DEVICE_UNLOCK)
  db.close()
  return Boolean(record?.wrapped)
})
export const unlockWithDevice = signal => withDatabase(async db => {
  const header = await savedHeader(db)
  const key = await openDevice(header.journalId, await readState(db, DEVICE_UNLOCK), signal)
  // It can have been turned off or replaced while the prompt was open.
  if (!await readState(db, DEVICE_UNLOCK) || (await savedHeader(db)).journalId !== header.journalId) throw conflict()
  signal?.throwIfAborted()
  return openVault(db, header, key)
})
export const unlockAfterReload = pass => withDatabase(async db => {
  const header = await savedHeader(db)
  return openVault(db, header, await openPass(pass, header.journalId))
})

// Open a backup or a Drive file with its password. Nothing is saved until
// install() runs. Every photo is authenticated on the way in.
export async function openCopy(file, password) {
  const copy = await openFile(file, password)
  const { journal, journalId, key, photos } = copy
  return { ...copy, install: ({ progress = () => {}, signal } = {}) => install(journalId, key, journal, async db => {
    const known = new Map(allPhotos(journal).map(photo => [photo.id, photo]))
    let done = 0
    for (const [id, slice] of photos) {
      signal?.throwIfAborted()
      const photo = known.get(id)
      let plain
      try { plain = new Blob([await unseal(key, lookContext(journalId, id), slice)]) }
      catch { throw failure('CORRUPT', 'A photo in this backup is damaged. Try another copy.') }
      if (!photo || await sha256(plain) !== photo.sha256) throw failure('CORRUPT', 'A photo in this backup is damaged. Try another copy.')
      // Independent bytes, never a view of the chosen file.
      const sealed = new Blob([await slice.arrayBuffer()])
      await transact(db, ['photos'], 'readwrite', tx => { tx.objectStore('photos').put(sealed, lookKey(journalId, id)) })
      progress(++done, photos.size)
    }
  }) }
}

// Remove the journal from this browser. Copies in Drive and backups stay.
export const erase = () => setup(() => withDatabase(async db => {
  await transact(db, ['state', 'photos'], 'readwrite', tx => { tx.objectStore('state').clear(); tx.objectStore('photos').clear() })
  db.close()
}))
