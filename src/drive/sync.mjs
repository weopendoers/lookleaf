// One sync run. Drive holds the journal as one small encrypted file and every
// photo as its own file. Files are never changed, only added and deleted.
//
// A device merges every journal file it has not read, publishes the result and
// deletes the files that its own file now covers. Merging gives the same
// result in any order, so devices need no lock, leader or common history.
import { DRIVE, FILE_EXTENSION } from '../names.mjs'
import { allPhotos, preference, today } from '../journal/edit.mjs'
import { mergeJournals } from '../journal/merge.mjs'
import { LIMITS, canonical, failure, isId } from '../journal/model.mjs'
import { sha256 } from '../vault/crypto.mjs'
import { FILE_TYPE, MAX_MANIFEST } from '../vault/file.mjs'
import { byAge, label, labeled } from './folders.mjs'

const JPEG = 'image/jpeg'
const MAX_JOURNAL = MAX_MANIFEST + 8192
const MAX_PHOTO = LIMITS.photoBytes + 64
const ROUNDS = 6
const digestOf = journal => sha256(canonical(journal))
const ofJournal = journalId => ` and appProperties has { key='journalId' and value='${journalId}' }`
const KINDS = { [JPEG]: 'ordinary', [FILE_TYPE]: 'encrypted' }

export const journalFiles = async (cloud, journalId) => (await cloud.find(labeled('journal-file') + (journalId ? ofJournal(journalId) : '')))
  .filter(file => file.ownedByMe === true && /^[0-9a-f]{32}$/.test(file.appProperties?.journalId ?? '')).sort(byAge)
export const downloadJournal = (cloud, file) => cloud.download(file, MAX_JOURNAL)

// Journals in this Drive, the most recently saved first.
export async function listJournals(cloud) {
  const journals = new Map()
  for (const file of (await journalFiles(cloud)).reverse()) {
    const { journalId } = file.appProperties
    if (!journals.has(journalId)) journals.set(journalId, { journalId, saved: file.createdTime, files: [] })
    journals.get(journalId).files.push(file)
  }
  return [...journals.values()]
}

// Two devices can start a first journal at the same moment. The journal that
// this one should join, or undefined. Before this one is in Drive, that is any
// other. Afterwards the smaller ID stays, so that never both join each other.
export async function rivalOf(cloud, journalId) {
  const journals = await listJournals(cloud), started = journals.some(item => item.journalId === journalId)
  return journals.filter(item => started ? item.journalId < journalId : item.journalId !== journalId).sort((a, b) => a.journalId < b.journalId ? -1 : 1)[0]
}
// Delete the files of a journal that was combined with this one, after a sync
// that found everything in place. files: the journal files that were read before.
// If there is another one by now, some device still uses that journal.
export async function removeJoined({ vault, cloud, joined }) {
  const files = await journalFiles(cloud, joined.journalId), { deleted } = vault.journal
  if (files.some(file => !joined.files.includes(keyOf(file)))) return
  const known = new Set([...allPhotos(vault.journal).map(photo => photo.id), ...Object.keys(deleted)])
  const photos = await cloud.find(labeled('photo') + ofJournal(joined.journalId))
  // The journal files go last. Until then an interrupted run can go on.
  for (const file of [...photos.filter(file => file.ownedByMe === true && known.has(file.appProperties.photoId)), ...files]) {
    try { await cloud.remove(file.id) }
    catch (error) { if (error.code !== 'DRIVE_DENIED') throw error }
  }
}

// read: what this device found in every journal file, {file: digest}. The
// digest is '' if the file cannot be read. Such a file is never deleted.
const UNREADABLE = ['CORRUPT', 'INVALID_FILE', 'INVALID_JOURNAL', 'OTHER_JOURNAL']
const keyOf = file => file.id + ' ' + file.sha256Checksum
// Whether there is a journal file that this device has not read.
export const hasNews = async (cloud, journalId, read) => (await journalFiles(cloud, journalId)).some(file => !Object.hasOwn(read, keyOf(file)))
// What the files of one journal say together, or null if none can be read.
export async function readJournals(cloud, vault, files) {
  let journal = null
  for (const file of files) {
    try {
      const next = await vault.readDriveFile(await downloadJournal(cloud, file))
      journal = journal ? mergeJournals(journal, next) : next
    } catch (error) { if (![...UNREADABLE, 'DRIVE_MISSING'].includes(error.code)) throw error }
  }
  return journal
}
export async function syncOnce({ vault, store, cloud, folders, read = {}, signal, progress = () => {} }) {
  // Another tab may have saved something since this one looked.
  await store.refresh()
  const { journalId } = vault, report = { read, unreadable: 0, waiting: 0, uploaded: 0, downloaded: 0, deleted: 0, refused: 0 }
  // Google can refuse to delete a single file. That must not keep everything
  // else from being saved, so the run goes on and the person hears about it.
  const refused = new Set()
  async function discard(id, how = 'remove') {
    try {
      await cloud[how](id)
      refused.delete(id)
      return true
    } catch (error) {
      if (error.code !== 'DRIVE_DENIED') throw error
      refused.add(id)
      return false
    } finally { report.refused = refused.size }
  }
  let photosOf = null // the journal whose photos are done
  for (let round = 0; round < ROUNDS; round++) {
    signal.throwIfAborted()
    let files = await journalFiles(cloud, journalId), again = false
    const known = Object.fromEntries(files.map(keyOf).filter(key => Object.hasOwn(report.read, key)).map(key => [key, report.read[key]]))
    report.read = known

    for (const file of files) {
      if (Object.hasOwn(known, keyOf(file))) continue
      let journal
      try {
        journal = await vault.readDriveFile(await downloadJournal(cloud, file))
      } catch (error) {
        if (error.code === 'DRIVE_MISSING') { again = true; continue }
        if (!UNREADABLE.includes(error.code)) throw error
        known[keyOf(file)] = ''
        continue
      }
      await store.merge(journal)
      known[keyOf(file)] = await digestOf(journal)
    }
    report.unreadable = Object.values(known).filter(digest => !digest).length

    // Publish what this device holds, unless a file already says exactly that.
    await store.settled()
    const journal = vault.journal, digest = await digestOf(journal)
    const isCurrent = file => known[keyOf(file)] === digest
    if (!files.some(isCurrent)) {
      progress('journal')
      const { blob } = await vault.driveFile()
      if (vault.journal !== journal) { again = true; continue }
      const file = await cloud.upload({ name: DRIVE.app + ' ' + today() + ' ' + digest.slice(0, 8) + FILE_EXTENSION, parent: folders.journal, mimeType: FILE_TYPE,
        appProperties: label('journal-file', { journalId }) }, blob)
      files = [...files, file]
      known[keyOf(file)] = digest
      again = true
    }
    // Every other file that was merged is now part of the current one.
    const [keep] = files.filter(isCurrent).sort((a, b) => a.id < b.id ? -1 : 1)
    for (const file of files) {
      if (file.id === keep.id || !known[keyOf(file)]) continue
      if (await discard(file.id)) delete known[keyOf(file)]
    }

    // Another round looks for journals of other devices. Listing every photo
    // again would only repeat what was just done.
    if (photosOf !== journal) await syncPhotos({ vault, cloud, folders, journal, signal, progress, report, discard })
    photosOf = journal
    await store.settled()
    if (!again && vault.journal === journal) break
  }
  return report
}

async function syncPhotos({ vault, cloud, folders, journal, signal, progress, report, discard }) {
  const { journalId } = vault, { deleted } = journal
  const kind = preference(journal, 'drivePhotos')
  if (!kind) throw failure('SETUP', 'Choose how photos are kept in Google Drive.')
  const photos = new Map(allPhotos(journal).map(photo => [photo.id, photo]))
  // {photo: {ordinary: [files], encrypted: [files]}}
  const copies = new Map([...photos.keys()].map(id => [id, { ordinary: [], encrypted: [] }]))
  // Encrypted files that this run opened, or made from bytes it opened. An
  // ordinary file needs no look inside: its checksum is in the journal.
  const opened = new Set()

  for (const file of (await cloud.find(labeled('photo') + ofJournal(journalId))).sort(byAge)) {
    const { photoId, lookId } = file.appProperties, tombstone = deleted[photoId] ?? deleted[lookId]
    if (!isId(photoId) || !isId(lookId) || file.ownedByMe !== true) continue
    if (tombstone) {
      if (await discard(file.id, tombstone.drive === 'trash' ? 'trash' : 'remove')) report.deleted++
      continue
    }
    // A photo this device has not heard of, or a picture someone replaced, stays.
    const type = KINDS[file.mimeType]
    if (!copies.has(photoId) || !type || type === 'ordinary' && file.sha256Checksum !== photos.get(photoId).sha256) continue
    copies.get(photoId)[type].push(file)
  }

  const passing = error => { if (!['DRIVE_MISSING', 'CORRUPT', 'CORRUPT_PHOTO'].includes(error.code)) throw error }
  // Get a photo that is missing or damaged here from the first good file.
  async function fetchPhoto(id) {
    const { ordinary, encrypted } = copies.get(id)
    for (const file of [...ordinary, ...encrypted]) {
      signal.throwIfAborted()
      try {
        const blob = await cloud.download(file, MAX_PHOTO)
        if (ordinary.includes(file)) await vault.addPhoto(id, new Blob([blob], { type: JPEG }))
        else { await vault.addSealedPhoto(id, blob); opened.add(file.id) }
        report.downloaded++
        return true
      } catch (error) { passing(error) }
    }
    return false
  }
  // The bytes to send, read and checked, or null if there are none.
  async function bytesOf(id) {
    const read = () => kind === 'ordinary' ? vault.photo(id) : vault.sealedPhoto(id)
    try { return await read() }
    catch (error) {
      passing(error)
      return await fetchPhoto(id) ? read() : null
    }
  }
  async function send(photo) {
    const blob = await bytesOf(photo.id)
    // Deleted a moment ago, which the next round takes care of, or not readable.
    if (!blob) return null
    const short = photo.id.slice(0, 8)
    const file = await cloud.upload({ parent: folders.photos, name: kind === 'ordinary' ? photo.date + ' ' + short + '.jpg' : 'Encrypted photo ' + short,
      mimeType: kind === 'ordinary' ? JPEG : FILE_TYPE, appProperties: label('photo', { journalId, lookId: photo.look, photoId: photo.id }) }, blob)
    opened.add(file.id)
    report.uploaded++
    return file
  }
  async function isGood(id, file) {
    if (KINDS[file.mimeType] === 'ordinary' || opened.has(file.id)) return true
    try {
      if (!await vault.isSealedPhoto(id, await cloud.download(file, MAX_PHOTO))) return false
      opened.add(file.id)
      return true
    } catch (error) { passing(error); return false }
  }

  let local = await vault.storedPhotos()
  const all = [...photos.values()], count = id => copies.get(id).ordinary.length + copies.get(id).encrypted.length
  const downloads = all.filter(({ id }) => !local.has(id) && count(id))
  const uploads = all.filter(({ id }) => !copies.get(id)[kind].length && (local.has(id) || count(id)))
  const total = downloads.length + uploads.length
  let done = 0
  const step = () => { signal.throwIfAborted(); progress('photos', done++, total) }
  for (const { id } of downloads) { step(); await fetchPhoto(id) }
  local = await vault.storedPhotos()
  for (const photo of uploads) {
    step()
    const file = local.has(photo.id) && await send(photo)
    if (file) copies.get(photo.id)[kind].push(file)
  }

  // Keep one file per photo, of the chosen kind. Nothing is removed before the
  // file that stays was checked, so a damaged one never replaces a good one.
  for (const photo of all) {
    const files = copies.get(photo.id), every = [...files.ordinary, ...files.encrypted]
    if (every.length < 2) continue
    signal.throwIfAborted()
    let keep
    for (const file of files[kind]) if (!keep && await isGood(photo.id, file)) keep = file
    keep ??= local.has(photo.id) ? await send(photo) : null
    if (keep) for (const file of every) if (file.id !== keep.id) await discard(file.id)
  }

  // Not readable here and not in Drive. Another device may still have them.
  local = await vault.storedPhotos()
  report.waiting = all.filter(({ id }) => !local.has(id)).length
}
