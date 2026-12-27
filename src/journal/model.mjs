// The shape of a journal and its rules. docs/data.md explains every field.
import { STAMP } from './clock.mjs'

export const FORMAT = 1
export const LIMITS = {
  // What a person can type.
  note: 2000, about: 4000, memory: 500, standard: 500, photosPerLook: 8,
  // What a stored record may hold. Joining two versions can exceed the first group.
  text: 20_000, message: 200_000, title: 200, settings: 100, photosStored: 100, photoBytes: 8 * 1024 * 1024,
}
// Everything a person sets for themselves. All of it syncs. docs/data.md lists
// the few settings that belong to one device instead.
export const PREFERENCES = {
  autoLock: { values: [true, false], initial: true },
  lockMinutes: { valid: value => Number.isInteger(value) && value >= 1 && value <= 1440, initial: 2 }, // kept while autoLock is off
  clarity: { values: ['compact', 'balanced', 'detail'], initial: 'balanced' },
  drivePhotos: { values: ['ordinary', 'encrypted'], initial: null },
  driveDelete: { values: ['forever', 'trash'], initial: 'forever' },
  chatLimit: { valid: value => Number.isInteger(value) && value >= 1 && value <= 1000, initial: 10 },
  askBeforeSending: { values: [true, false], initial: true },
  pictureNotice: { values: [true, false], initial: true }, // false once the person read and confirmed it
  storageLimit: { valid: value => value === null || Number.isInteger(value) && value >= 100 && value <= 1_000_000, initial: null }, // MB, only warns
}

export const failure = (code, message) => Object.assign(new Error(message), { code })
const invalid = what => failure('INVALID_JOURNAL', 'The journal has an invalid ' + what + '.')
const newer = () => failure('NEWER_FORMAT', 'This journal was saved by a newer version of Lookleaf. Update the app on this device first.')
function check(condition, what) { if (!condition) throw invalid(what) }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const isId = value => typeof value === 'string' && UUID.test(value)
const isStamp = value => typeof value === 'string' && STAMP.test(value)
const isText = max => value => typeof value === 'string' && value.length <= max
const isSimple = value => value === null || typeof value === 'boolean' || Number.isFinite(value) || isText(LIMITS.title)(value)
const isFlag = value => typeof value === 'boolean'
const isTime = value => Number.isSafeInteger(value) && value >= 0
const isHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const isPlain = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

// Unknown fields are refused, except settings, which a newer version may have
// added: they do nothing here, and are kept and synced as they are. Any other
// change to the shape needs a new FORMAT, and an older app asks for an update
// instead of dropping data.
function record(value, required, optional, what) {
  check(isPlain(value), what)
  for (const key of Reflect.ownKeys(value)) check(Object.hasOwn(required, key) || Object.hasOwn(optional, key), what)
  for (const [key, valid] of Object.entries(required)) check(Object.hasOwn(value, key) && valid(value[key]), what)
  for (const [key, valid] of Object.entries(optional)) if (Object.hasOwn(value, key)) check(valid(value[key]), what)
  return true
}
function table(value, what, visit, key = isId) {
  check(isPlain(value), what + ' list')
  for (const [id, item] of Object.entries(value)) {
    check(key(id), what)
    visit(item, id)
  }
}
const choice = (valid, what) => value => record(value, { value: valid, at: isStamp }, {}, what)
function isVersions(value) {
  return Array.isArray(value) && value.length <= 50 && value.every(item => record(item, {
    text: isText(LIMITS.text),
    seen: seen => isPlain(seen) && Object.entries(seen).length > 0 &&
      Object.entries(seen).every(([device, count]) => /^[0-9a-f]{8}$/.test(device) && Number.isInteger(count) && count > 0),
  }, {}, 'text'))
}

export function isKeyslot(value) {
  const base64 = length => item => typeof item === 'string' && item.length === length && /^[A-Za-z0-9+/]+=*$/.test(item)
  return record(value, { salt: base64(24), iterations: count => Number.isInteger(count) && count >= 100_000 && count <= 10_000_000,
    iv: base64(16), wrapped: base64(64) }, {}, 'password entry')
}

export function validate(journal) {
  check(isPlain(journal), 'format')
  if (Number.isInteger(journal.format) && journal.format > FORMAT) throw newer()
  const parts = ['looks', 'prefs', 'about', 'standards', 'ratings', 'conversations', 'keys', 'deleted']
  record(journal, { format: value => value === FORMAT, ...Object.fromEntries(parts.map(part => [part, isPlain])),
    access: isPlain }, {}, 'format')
  record(journal.access, { keyslot: isKeyslot, at: isStamp }, {}, 'password entry')

  const photos = new Set(), side = value => Number.isInteger(value) && value > 0 && value <= 65535
  table(journal.looks, 'look', look => {
    record(look, { created: isTime, date: isDate, liked: isFlag, note: isVersions, photos: isPlain,
      at: at => record(at, { date: isStamp, liked: isStamp }, {}, 'look') }, {}, 'look')
    check(Object.keys(look.photos).length <= LIMITS.photosStored, 'look')
    table(look.photos, 'photo', (photo, id) => {
      check(!photos.has(id), 'photo')
      photos.add(id)
      record(photo, { added: isStamp, width: side, height: side, sha256: isHash,
        size: size => Number.isInteger(size) && size > 0 && size <= LIMITS.photoBytes }, { ai: value => value === true }, 'photo')
    })
  })

  table(journal.prefs, 'setting', (item, name) => {
    const { values, valid = value => values.includes(value) } = Object.hasOwn(PREFERENCES, name) ? PREFERENCES[name] : { valid: isSimple }
    choice(valid, 'setting')(item)
  }, name => /^[a-z][a-zA-Z]{0,39}$/.test(name))
  check(Object.keys(journal.prefs).length <= LIMITS.settings, 'setting list')

  record(journal.about, { text: isVersions, remember: choice(isFlag, 'About Me'), memories: isPlain }, {}, 'About Me')
  table(journal.about.memories, 'memory', item =>
    record(item, { text: isText(LIMITS.memory), created: isTime, at: isStamp }, {}, 'memory'))

  table(journal.standards, 'standard', item =>
    record(item, { text: isText(LIMITS.standard), created: isTime, at: isStamp }, {}, 'standard'))
  table(journal.ratings, 'rating', (item, key) => {
    const [standard, photo] = key.split('.')
    check(Object.hasOwn(journal.standards, standard) && photos.has(photo), 'rating')
    record(item, { value: value => value === null || Number.isInteger(value) && value >= 1 && value <= 5,
      by: by => by === 'ai' || by === 'person', standard: isStamp, at: isStamp }, { model: isText(200) }, 'rating')
  }, key => { const parts = key.split('.'); return parts.length === 2 && parts.every(isId) })

  table(journal.conversations, 'conversation', item => {
    record(item, { created: isTime, title: choice(isText(LIMITS.title), 'conversation'),
      useAbout: choice(isFlag, 'conversation'), messages: isPlain }, {}, 'conversation')
    table(item.messages, 'message', message => record(message, {
      role: role => role === 'user' || role === 'assistant', text: isText(LIMITS.message), at: isStamp,
    }, {
      photos: list => Array.isArray(list) && list.length > 0 && list.length <= LIMITS.photosPerLook &&
        list.every(photo => record(photo, { id: isId, width: side, height: side }, { look: isId, ai: value => value === true, from: isId }, 'message') &&
          (!Object.hasOwn(photo, 'from') || photo.ai === true && photo.from !== photo.id)),
      stopped: value => value === true, model: isText(200),
    }, 'message'))
  })

  table(journal.keys, 'key', choice(value => value === null || isText(1000)(value) && value.length > 0, 'key'),
    name => name === 'openai')
  table(journal.deleted, 'deletion', item =>
    record(item, { at: isStamp, drive: value => PREFERENCES.driveDelete.values.includes(value) }, {}, 'deletion'))
}

export function emptyJournal(keyslot, stamp) {
  return { format: FORMAT, looks: {}, prefs: {}, about: { text: [], remember: { value: false, at: stamp }, memories: {} },
    standards: {}, ratings: {}, conversations: {}, keys: {}, deleted: {}, access: { keyslot, at: stamp } }
}

// The same content always gives the same text, whatever order it was built in.
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}
