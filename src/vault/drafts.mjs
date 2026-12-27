// One unfinished look, one edit of a saved look, one unfinished chat message,
// with photos, and one edit of something AI remembers. They survive a lock, a refresh and a restart, and stay on this device.
import { failure, isId } from '../journal/model.mjs'
import { JPEG, draftContext } from './contexts.mjs'
import { seal, sealJson, unsealJson } from './crypto.mjs'
import { DRAFT, draftKey, under } from './database.mjs'

const KINDS = ['look', 'edit', 'chat', 'memory']

// Inside a transaction, also the one of the save that finishes the draft.
export function dropDraft(tx, guard, journalId, kind) {
  tx.objectStore('state').delete(DRAFT + kind)
  const all = tx.objectStore('photos'), names = all.getAllKeys(under(draftKey(journalId, kind, '')))
  names.onsuccess = guard(() => { for (const name of names.result) all.delete(name) })
}

export const createDrafts = ({ key, journalId, guarded, rows, own, writeOwn, openPhoto }) => ({
  // data: plain values. photos: [{id, width, height, size, sha256, blob}].
  async saveDraft(kind, { data, photos = [] }) {
    if (!KINDS.includes(kind)) throw new TypeError('Unknown draft')
    const prefix = draftKey(journalId, kind, ''), stored = new Set(await guarded(() => rows(all => all.getAllKeys(under(prefix))))), added = []
    for (const { id, blob } of photos) {
      if (!isId(id) || blob?.type !== JPEG) throw failure('INVALID_PHOTO', 'This photo cannot be kept.')
      if (!stored.has(prefix + id)) added.push([prefix + id, await seal(key, draftContext(journalId, kind, id), await blob.arrayBuffer())])
    }
    const details = photos.map(({ blob, ...photo }) => photo), keep = new Set(photos.map(photo => prefix + photo.id))
    const sealed = await guarded(() => sealJson(key, draftContext(journalId, kind), { saved: Date.now(), data, photos: details }))
    await writeOwn(['state', 'photos'], (tx, guard) => {
      tx.objectStore('state').put({ revision: crypto.randomUUID(), sealed }, DRAFT + kind)
      const all = tx.objectStore('photos'), names = all.getAllKeys(under(prefix))
      for (const [name, blob] of added) all.put(blob, name)
      names.onsuccess = guard(() => { for (const name of names.result) if (!keep.has(name)) all.delete(name) })
    })
  },
  hasDraft: async kind => Boolean(await own(DRAFT + kind)),
  // {saved, data, photos} or null. A photo that cannot be read is left out.
  async draft(kind) {
    const record = await own(DRAFT + kind)
    if (!record) return null
    let value
    try { value = await guarded(() => unsealJson(key, draftContext(journalId, kind), record.sealed)) }
    catch (error) { if (error.code === 'CLOSED') throw error; return null }
    const photos = []
    for (const photo of value.photos) {
      const sealed = await guarded(() => rows(all => all.get(draftKey(journalId, kind, photo.id))))
      const blob = await openPhoto(sealed, draftContext(journalId, kind, photo.id)).catch(() => null)
      if (blob) photos.push({ ...photo, blob })
    }
    return { ...value, photos }
  },
  removeDraft: kind => writeOwn(['state', 'photos'], (tx, guard) => dropDraft(tx, guard, journalId, kind)),
})
