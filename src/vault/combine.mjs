// Combine the journal here with another one, usually from Drive. Everything is
// encrypted again with the other journal's key. Its password then opens the result.
import { mergeJournals } from '../journal/merge.mjs'
import { chatContext, draftContext, lookContext, secretContext } from './contexts.mjs'
import { seal, sealJson, unsealJson } from './crypto.mjs'
import { DEVICE_UNLOCK, DRAFT, HEADER, SECRET, transact, under } from './database.mjs'
import { conflict, prepareHeader, prunePhotos } from './header.mjs'

// Photos already copied for a journal that was not joined after all.
export const clearCopies = ({ writeOwn }, otherId) => writeOwn(['state', 'photos'], (tx, guard) => {
  const all = tx.objectStore('photos'), names = all.getAllKeys(under(otherId + '/'))
  names.onsuccess = guard(() => { for (const name of names.result) all.delete(name) })
})

// One attempt. inner: the open vault's parts. base and journal: its state now.
// Returns the new header and journal, or throws CONFLICT if anything was saved
// here meanwhile.
export async function copyInto(other, { db, key, journalId, check, guarded, rows, own, openPhoto }, base, journal) {
  const to = other.journalId, joined = mergeJournals(journal, other.journal)
  // Its own password stamp, so that a newer password in Drive still wins. And
  // its own choice for photos in Drive, because that is where they are.
  joined.access = other.journal.access
  if (other.journal.prefs.drivePhotos) joined.prefs.drivePhotos = other.journal.prefs.drivePhotos
  const next = { ...await prepareHeader(other.key, to, joined), device: base.device }
  // Copy the photos first. They count only once the header names their journal.
  const contexts = { look: lookContext, chat: chatContext, draft: draftContext }
  // Small copies are made again when they are needed.
  const small = under(journalId + '/small/'), withoutSmall = names => names.filter(name => !(name >= small.lower && name <= small.upper))
  const names = withoutSmall(await guarded(() => rows(photos => photos.getAllKeys(under(journalId + '/')))))
  for (const name of names) {
    const [, kind, ...rest] = name.split('/')
    const plain = await openPhoto(await guarded(() => rows(photos => photos.get(name))), contexts[kind](journalId, ...rest))
      .catch(error => { if (error.code !== 'CORRUPT_PHOTO') throw error })
    if (!plain) continue // Damaged. Sync can still fetch it.
    const sealed = await seal(other.key, contexts[kind](to, ...rest), await plain.arrayBuffer())
    check()
    await rows(photos => { photos.put(sealed, [to, kind, ...rest].join('/')) }, 'readwrite')
  }
  const values = new Map(), revisions = new Map()
  for (const [prefix, context] of [[SECRET, secretContext], [DRAFT, draftContext]]) {
    for (const name of await guarded(() => transact(db, ['state'], 'readonly', tx => tx.objectStore('state').getAllKeys(under(prefix))))) {
      const record = await own(name), id = name.slice(prefix.length)
      if (!record) continue
      revisions.set(name, record.revision)
      values.set(name, { revision: record.revision, sealed: await sealJson(other.key, context(to, id), await unsealJson(key, context(journalId, id), record.sealed)) })
    }
  }
  await transact(db, ['state', 'photos'], 'readwrite', (tx, guard) => {
    const state = tx.objectStore('state'), current = state.get(HEADER), own = state.getAllKeys(), found = new Map()
    own.onsuccess = guard(() => { for (const name of own.result) if (name.startsWith(SECRET) || name.startsWith(DRAFT)) { const read = state.get(name); read.onsuccess = guard(() => found.set(name, read.result.revision)) } })
    const stored = tx.objectStore('photos').getAllKeys(under(journalId + '/'))
    stored.onsuccess = guard(() => {
      // After the requests above, so that everything is known here.
      const last = state.get(HEADER)
      last.onsuccess = guard(() => {
        check()
        const same = found.size === revisions.size && [...found].every(([name, revision]) => revisions.get(name) === revision)
        if (current.result?.revision !== base.revision || !same || withoutSmall(stored.result).join() !== names.join()) throw conflict()
        state.put(next, HEADER)
        state.delete(DEVICE_UNLOCK)
        for (const [name, record] of values) state.put(record, name)
        prunePhotos(tx, guard, to, joined)
      })
    })
  })
  return { header: next, journal: joined }
}
