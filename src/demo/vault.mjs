// The journal of the demo. It has the same functions as an open vault, so
// screens work as always, but everything is in memory and goes with the page.
// It uses no database, no storage, no key and no Drive.
import { allPhotos } from '../journal/edit.mjs'
import { failure, validate } from '../journal/model.mjs'
import { newDevice } from '../journal/clock.mjs'
import { BACKUP_REMINDER, DEVICE_OFFER } from '../names.mjs'
import { JPEG } from '../vault/contexts.mjs'
import { sha256 } from '../vault/crypto.mjs'
import { chatPhotos } from '../vault/header.mjs'

const notHere = () => failure('DEMO', 'This needs a journal of your own.')
async function download(address) {
  const response = await fetch(address)
  const blob = response.ok ? await response.blob() : null
  if (blob?.type !== JPEG) throw failure('PHOTO', 'This picture of the demo could not be loaded.')
  return blob
}

// files: Map of photo ID to the address of its picture, for looks and messages.
export function createDemoVault(journal, files) {
  let open = true, revision = 1
  const blobs = new Map(), small = new Map(), drafts = new Map()
  // There is nothing to back up and no password to replace, so it never offers that.
  const secrets = new Map([[BACKUP_REMINDER, true], [DEVICE_OFFER, true]])
  function check() { if (!open) throw failure('CLOSED', 'The demo has ended.') }
  async function picture(id) {
    check()
    if (!blobs.has(id) && files.has(id)) {
      const blob = await download(files.get(id))
      check()
      blobs.set(id, blob)
    }
    return blobs.get(id) ?? null
  }
  const refuse = async () => { throw notHere() }

  return {
    get journal() { return journal },
    get journalId() { return 'demo' },
    get revision() { return revision },
    device: newDevice(),
    reloadPass: null, // A refresh ends the demo.

    async save(next, { photos = new Map(), chatPhotos: asked = [], clearDraft } = {}) {
      check()
      validate(next)
      const base = revision, wanted = new Map(allPhotos(next).map(photo => [photo.id, photo])), named = chatPhotos(next)
      for (const [id, blob] of photos) {
        const { size, sha256: digest } = wanted.get(id) ?? {}
        if (blob.type !== JPEG || blob.size !== size || await sha256(blob) !== digest) throw failure('INVALID_PHOTO', 'The photo does not match its description.')
      }
      for (const { conversation, id, blob } of asked) if (!named.has(conversation + '/' + id) || blob?.type !== JPEG) throw failure('INVALID_PHOTO', 'This photo cannot be kept.')
      check()
      if (revision !== base) throw failure('CONFLICT', 'The journal changed meanwhile.')
      for (const [id, blob] of photos) blobs.set(id, blob)
      for (const { id, blob } of asked) blobs.set(id, blob)
      const kept = new Set([...wanted.keys(), ...[...named].map(name => name.split('/')[1])])
      for (const map of [blobs, small, files]) for (const id of map.keys()) if (!kept.has(id)) map.delete(id)
      if (clearDraft) drafts.delete(clearDraft)
      journal = next
      revision++
    },
    refresh: async () => check(),

    photo: picture,
    chatPhoto: (conversation, id) => picture(id),
    async smallPhoto(id) { check(); return small.get(id) ?? null },
    async keepSmallPhoto(id, blob) { check(); small.set(id, blob) },

    async secret(name) { check(); return structuredClone(secrets.get(name) ?? null) },
    async setSecret(name, value) { check(); if (value === null) secrets.delete(name); else secrets.set(name, structuredClone(value)) },
    async changeSecret(name, change) {
      check()
      const value = change(structuredClone(secrets.get(name) ?? null))
      if (value !== undefined) secrets.set(name, structuredClone(value))
      return value
    },

    async saveDraft(kind, { data, photos = [] }) { check(); drafts.set(kind, { saved: Date.now(), data: structuredClone(data), photos: photos.map(photo => ({ ...photo })) }) },
    async hasDraft(kind) { check(); return drafts.has(kind) },
    async draft(kind) { check(); const kept = drafts.get(kind); return kept ? { ...kept, data: structuredClone(kept.data), photos: kept.photos.map(photo => ({ ...photo })) } : null },
    async removeDraft(kind) { check(); drafts.delete(kind) },

    async size() { check(); return allPhotos(journal).reduce((sum, photo) => sum + photo.size, 0) },
    hasDeviceUnlock: async () => false,
    removeDeviceUnlock: async () => {},
    ...Object.fromEntries(['backup', 'changePassword', 'enableDeviceUnlock', 'joinWith', 'storedPhotos', 'sealedPhoto', 'isSealedPhoto',
      'addSealedPhoto', 'addPhoto', 'driveFile', 'readDriveFile'].map(name => [name, refuse])),

    close() {
      open = false
      journal = null
      for (const map of [blobs, small, drafts, secrets, files]) map.clear()
    },
  }
}

// Google Drive, always off.
export const demoDrive = { state: { status: 'off' }, subscribe() {}, async start() {}, async reread() {} }
