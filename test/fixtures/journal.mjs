import { createHash } from 'node:crypto'
import { createClock } from '../../src/journal/clock.mjs'
import { aboutText, changeLook, writeAbout } from '../../src/journal/edit.mjs'
import { emptyJournal } from '../../src/journal/model.mjs'
import { readText } from '../../src/journal/text.mjs'

export const PASSWORD = 'Fictional rehearsal only'
export const NEXT_PASSWORD = 'Fictional replacement words'
export const KEYSLOT = { salt: 'A'.repeat(22) + '==', iterations: 600_000, iv: 'A'.repeat(16), wrapped: 'A'.repeat(64) }

// Fictional bytes. Nothing in these modules decodes a picture.
export function photo(seed = crypto.randomUUID(), size = 600) {
  const bytes = new Uint8Array(size)
  bytes.set(new TextEncoder().encode(seed).subarray(0, size))
  bytes.set([0xff, 0xd8, 0xff])
  return { id: crypto.randomUUID(), width: 1080, height: 1440, size,
    sha256: createHash('sha256').update(bytes).digest('hex'), blob: new Blob([bytes], { type: 'image/jpeg' }) }
}
export const blobs = (...photos) => ({ photos: new Map(photos.map(({ id, blob }) => [id, blob])) })
export const bytesOf = async blob => Buffer.from(await blob.arrayBuffer())

export const device = n => String(n).padStart(8, '0')
export function newDocument(n = 1) {
  const clock = createClock(device(n))
  return { journal: emptyJournal({ ...KEYSLOT }, clock.tick()), clock }
}

// Changes by someone who sees the text as it is in this journal now.
export const writeNote = (journal, clock, id, note, more) => changeLook(journal, clock, id, { ...more, note, noteFrom: readText(journal.looks[id]?.note ?? []) })
export const writeAboutMe = (journal, clock, text) => writeAbout(journal, clock, text, aboutText(journal))
