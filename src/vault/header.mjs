// The stored journal: one encrypted value, and which photos belong to it.
import { allPhotos } from '../journal/edit.mjs'
import { failure, validate } from '../journal/model.mjs'
import { sealJson, unsealJson } from './crypto.mjs'

export const conflict = () => failure('CONFLICT', 'The journal changed in another tab.')
const damaged = () => failure('CORRUPT', 'The journal in this browser is damaged. Keep your browser data and open a backup in another browser.')
const manifestContext = ({ journalId, revision }) => 'journal/' + journalId + '/' + revision

export async function prepareHeader(key, journalId, journal) {
  validate(journal)
  const revision = crypto.randomUUID()
  return { format: 1, journalId, revision, keyslot: journal.access.keyslot,
    manifest: await sealJson(key, manifestContext({ journalId, revision }), journal) }
}
export async function readJournal(key, header) {
  let journal
  try { journal = await unsealJson(key, manifestContext(header), header.manifest) }
  catch { throw damaged() }
  validate(journal)
  return journal
}

// Photos that a message names and no look holds, as <conversation>/<photo>.
export const chatPhotos = journal => new Set(Object.entries(journal.conversations).flatMap(([id, { messages }]) =>
  Object.values(messages).flatMap(message => (message.photos ?? []).filter(photo => !photo.look).map(photo => id + '/' + photo.id))))
// Remove photo objects that nothing in the journal names any more.
export function prunePhotos(tx, guard, journalId, journal) {
  const photos = tx.objectStore('photos'), looks = new Set(allPhotos(journal).map(photo => photo.id)), asked = chatPhotos(journal)
  const request = photos.getAllKeys()
  request.onsuccess = guard(() => {
    for (const key of request.result) {
      const [owner, kind, id, photo] = key.split('/')
      const kept = owner === journalId && (kind === 'draft' || (kind === 'look' || kind === 'small' ? looks.has(id) : asked.has(id + '/' + photo)))
      if (!kept) photos.delete(key)
    }
  })
}
