// Every change to a journal goes through one of these. Call them inside
// store.update((journal, clock) => …). They set the stamps that merging needs.
import { LIMITS, PREFERENCES, failure, isDate } from './model.mjs'
import { readText, writeText } from './text.mjs'
import { withoutDeleted } from './merge.mjs'

export const newId = () => crypto.randomUUID()
export function today(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

function find(table, id, what) {
  if (!Object.hasOwn(table, id)) throw failure('GONE', 'This ' + what + ' was deleted.')
  return table[id]
}
const limited = (text, max, old = '') => {
  if (text.length > Math.max(max, old.length)) throw failure('TOO_LONG', 'Use ' + max.toLocaleString('en-US') + ' characters or fewer.')
  return text
}

// Reading
export const preference = (journal, name) => journal.prefs[name]?.value ?? PREFERENCES[name].initial
export const photosOf = look => Object.entries(look.photos).map(([id, photo]) => ({ id, ...photo }))
  .sort((a, b) => a.added < b.added ? -1 : a.added > b.added ? 1 : a.id < b.id ? -1 : 1)
// Newest first, in the plain form that screens show.
export const listLooks = journal => Object.entries(journal.looks).map(([id, look]) => (
  { id, date: look.date, created: look.created, liked: look.liked, note: readText(look.note), photos: photosOf(look) }))
  .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created || a.id.localeCompare(b.id))
export const allPhotos = journal => Object.entries(journal.looks).flatMap(([look, item]) =>
  Object.entries(item.photos).map(([id, photo]) => ({ id, look, date: item.date, ...photo })))
export const aboutText = journal => readText(journal.about.text)
export const memories = journal => Object.entries(journal.about.memories).map(([id, item]) => ({ id, ...item }))
  .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))

const noDate = () => failure('DATE', 'Choose a date.')

// The day a photo of a message was worn, for a request to AI. A photo that was
// only asked about, or whose look was deleted, has none. Then send none.
export const wornOn = (journal, { id, look }) => look && journal.looks[look]?.photos[id] ? journal.looks[look].date : undefined

// Looks. photos: [{id, width, height, size, sha256, ai?}] from src/photo.mjs.
export function addLook(journal, clock, { id = newId(), date = today(), note = '', liked = false, photos, created = Date.now() }) {
  if (!photos?.length) throw failure('NO_PHOTO', 'Choose a photo first.')
  if (!isDate(date)) throw noDate()
  const at = clock.tick()
  journal.looks[id] = { created, date, liked, note: writeText([], limited(note, LIMITS.note), clock.device), photos: {}, at: { date: at, liked: at } }
  for (const photo of photos) addPhoto(journal, clock, id, photo)
  return id
}
export function addPhoto(journal, clock, lookId, { id, width, height, size, sha256, ai }) {
  const look = find(journal.looks, lookId, 'look')
  if (Object.keys(look.photos).length >= LIMITS.photosPerLook) throw failure('FULL', 'A look can hold ' + LIMITS.photosPerLook + ' photos.')
  look.photos[id] = { added: clock.tick(), width, height, size, sha256, ...(ai ? { ai: true } : {}) }
}
// A new text needs the one the person started from, so that a change from
// elsewhere in the meantime is kept. Without it, that change would vanish.
function startingText(from) {
  if (typeof from !== 'string') throw new TypeError('Pass the text the person started from.')
  return from
}
// noteFrom: the note as the person saw it when they started to edit.
export function changeLook(journal, clock, id, { date, liked, note, noteFrom }) {
  const look = find(journal.looks, id, 'look')
  if (date !== undefined && date !== look.date) {
    if (!isDate(date)) throw noDate()
    look.date = date
    look.at.date = clock.tick()
  }
  if (liked !== undefined && liked !== look.liked) {
    look.liked = liked
    look.at.liked = clock.tick()
  }
  if (note !== undefined) look.note = writeText(look.note, limited(note, LIMITS.note, readText(look.note)), clock.device, startingText(noteFrom))
}

// Deleting works the same for a look, photo, memory, standard, conversation or
// message. Only its ID stays, so that no other device brings it back.
export function remove(journal, clock, ...ids) {
  const at = clock.tick(), drive = preference(journal, 'driveDelete')
  for (const id of ids) journal.deleted[id] ??= { at, drive }
  Object.assign(journal, withoutDeleted(journal))
}
export function deleteLook(journal, clock, id) {
  const look = journal.looks[id]
  if (look) remove(journal, clock, id, ...Object.keys(look.photos))
}

export function setPreference(journal, clock, name, value) {
  if (preference(journal, name) !== value || !journal.prefs[name]) journal.prefs[name] = { value, at: clock.tick() }
}

// About Me
// from: the text the person started from, as for a note.
export function writeAbout(journal, clock, text, from) {
  journal.about.text = writeText(journal.about.text, limited(text, LIMITS.about, aboutText(journal)), clock.device, startingText(from))
}
export function setRemember(journal, clock, value) {
  if (journal.about.remember.value !== value) journal.about.remember = { value, at: clock.tick() }
}
// Only for something the person accepted.
export function addMemory(journal, clock, text, id = newId()) {
  journal.about.memories[id] = { text: limited(text, LIMITS.memory), created: Date.now(), at: clock.tick() }
  return id
}
export function changeMemory(journal, clock, id, text) {
  const item = find(journal.about.memories, id, 'memory')
  if (item.text !== text) Object.assign(item, { text: limited(text, LIMITS.memory), at: clock.tick() })
}
