import assert from 'node:assert/strict'
import test from 'node:test'
import { STAMP, createClock, latestStamp } from '../src/journal/clock.mjs'
import { addLook, addMemory, addPhoto, aboutText, allPhotos, changeLook, changeMemory, deleteLook, listLooks, memories, preference, remove,
  setPreference, setRemember, wornOn, writeAbout } from '../src/journal/edit.mjs'
import { mergeJournals } from '../src/journal/merge.mjs'
import { FORMAT, LIMITS, canonical, isDate, validate } from '../src/journal/model.mjs'
import { mergeText, readText, writeText } from '../src/journal/text.mjs'
import { device, newDocument, photo, writeAboutMe, writeNote } from './fixtures/journal.mjs'

const copy = structuredClone
const clockFor = (n, journal) => createClock(device(n), latestStamp(journal))
const same = (a, b, message) => assert.equal(canonical(a), canonical(b), message)
const uuid = () => crypto.randomUUID()

test('stamps always move forward, even if a device clock runs behind', () => {
  let now = 1_800_000_000_000
  const ahead = createClock(device(1), '', () => now)
  const first = ahead.tick(), second = ahead.tick()
  assert.match(first, STAMP)
  assert.ok(second > first)
  const behind = createClock(device(2), '', () => now - 86_400_000)
  behind.see(second)
  assert.ok(behind.tick() > second)
  for (let i = 0; i < 50_000; i++) { const before = ahead.tick(); assert.ok(ahead.tick() > before) }
  assert.equal(latestStamp({ a: [{ at: first }, { at: { date: second, liked: first } }], note: 'zzzzzzzzz' }), second)
  assert.equal(latestStamp({ photo: { added: second }, rating: { standard: first } }), second)
})

test('a note that looks like a stamp does not push the clock', () => {
  const { journal, clock } = newDocument(), before = clock.tick()
  addLook(journal, clock, { note: 'zzzzzzzzz-zzz-00000000', photos: [photo()] })
  assert.ok(latestStamp(journal) > before && latestStamp(journal) < 'zzzzzzzzz')
  setPreference(journal, clockFor(2, journal), 'clarity', 'compact')
  validate(journal)
})

test('the same words typed on two devices end the same everywhere', () => {
  const a = writeText([], 'Linen shirt', device(1)), b = writeText([], 'Linen shirt', device(2))
  same(mergeText(a, b), mergeText(b, a))
  assert.equal(readText(mergeText(a, b)), 'Linen shirt')
})

test('a text that changed since the person opened it stays next to theirs', () => {
  const { journal, clock } = newDocument(), id = addLook(journal, clock, { note: 'Linen', photos: [photo()] }), note = () => listLooks(journal)[0].note
  writeNote(journal, clock, id, 'Linen, from the phone')
  // The editor was opened before that.
  changeLook(journal, clock, id, { note: 'Linen and a belt', noteFrom: 'Linen' })
  assert.equal(note(), 'Linen, from the phone\n\nLinen and a belt')
  changeLook(journal, clock, id, { note: 'Linen', noteFrom: 'Linen' })
  assert.equal(note(), 'Linen, from the phone\n\nLinen and a belt', 'nothing was typed, so nothing changes')
  changeLook(journal, clock, id, { note: 'Tidy', noteFrom: note() })
  assert.equal(note(), 'Tidy')
  writeAbout(journal, clock, 'I like navy.', '')
  writeAbout(journal, clock, 'I cycle.', '')
  assert.equal(aboutText(journal), 'I like navy.\n\nI cycle.')
  validate(journal)
})

test('a look needs a real date', () => {
  const { journal, clock } = newDocument()
  assert.throws(() => addLook(journal, clock, { date: '', photos: [photo()] }), { code: 'DATE' })
  assert.deepEqual(journal.looks, {})
})

test('merging gives the same journal in every order', () => {
  let seed = 20261226
  const random = max => { seed = seed * 1103515245 + 12345 & 0x7fffffff; return (seed >> 8) % max }
  for (let run = 0; run < 400; run++) {
    const base = newDocument().journal
    // Clocks that are apart, and few different words, so that texts are often equal.
    const devices = [1, 2, 3].map(n => { const journal = copy(base); return { journal, clock: createClock(device(n), latestStamp(journal), () => 1.7e12 + (n - 2) * 1e10 + random(5)) } })
    for (let step = 0; step < 18; step++) {
      const { journal, clock } = devices[random(3)], looks = Object.keys(journal.looks), id = looks[random(looks.length || 1)], known = Object.keys(journal.about.memories)
      const action = random(8)
      if (action === 0) addLook(journal, clock, { photos: [photo(String(step), 10)] })
      else if (action === 1 && id) writeNote(journal, clock, id, 'text ' + random(3), { liked: Boolean(random(2)), date: '2026-01-0' + (1 + random(9)) })
      else if (action === 2 && id) deleteLook(journal, clock, id)
      else if (action === 3) writeAboutMe(journal, clock, 'about ' + random(3))
      else if (action === 4) setPreference(journal, clock, 'driveDelete', ['trash', 'forever'][random(2)])
      else if (action === 5) addMemory(journal, clock, 'memory')
      else if (action === 6 && known.length) changeMemory(journal, clock, known[random(known.length)], 'memory ' + random(3))
      else { const other = devices[random(3)].journal; Object.assign(journal, mergeJournals(journal, other)); clock.see(latestStamp(other)) }
    }
    const [a, b, c] = devices.map(item => item.journal), merge = mergeJournals
    const [first, ...others] = [merge(merge(a, b), c), merge(a, merge(b, c)), merge(merge(c, a), b), merge(merge(merge(a, b), c), b)]
    for (const other of others) same(first, other, 'run ' + run)
  }
})

test('a note keeps one version until two devices change it at once', () => {
  const start = writeText([], 'Linen shirt', device(1))
  assert.equal(writeText(start, 'Linen shirt', device(2)), start)
  const a = writeText(start, 'Linen shirt, belt', device(1)), b = writeText(start, 'Linen shirt, sandals', device(2))
  assert.equal(readText(mergeText(start, a)), 'Linen shirt, belt')
  const both = mergeText(a, b)
  same(both, mergeText(b, a))
  assert.equal(readText(both), 'Linen shirt, belt\n\nLinen shirt, sandals')
  const settled = writeText(both, 'Linen shirt, belt, sandals', device(2))
  assert.equal(settled.length, 1)
  same(mergeText(settled, both), settled)
})

test('clearing a note survives a merge with the old text', () => {
  const start = writeText([], 'Draft', device(1)), cleared = writeText(start, '', device(1))
  assert.equal(readText(mergeText(start, cleared)), '')
})

test('changes to different parts of one look are all kept', () => {
  const { journal, clock } = newDocument()
  const id = addLook(journal, clock, { date: '2026-05-01', note: 'Office', photos: [photo()] })
  const a = copy(journal), b = copy(journal)
  changeLook(a, clockFor(1, a), id, { liked: true })
  writeNote(b, clockFor(2, b), id, 'Office party', { date: '2026-05-02' })
  addPhoto(b, clockFor(2, b), id, photo())
  const [look] = listLooks(mergeJournals(a, b))
  assert.deepEqual([look.liked, look.date, look.note, look.photos.length], [true, '2026-05-02', 'Office party', 2])
})

test('deleting wins over any later change and leaves nothing personal behind', () => {
  const { journal, clock } = newDocument(), picture = photo()
  const id = addLook(journal, clock, { note: 'Fictional gala', photos: [picture] })
  const a = copy(journal), b = copy(journal)
  setPreference(a, clockFor(1, a), 'driveDelete', 'trash')
  deleteLook(a, clockFor(1, a), id)
  writeNote(b, clockFor(2, b), id, 'Fictional gala again')
  const merged = mergeJournals(a, b)
  assert.deepEqual(merged.looks, {})
  assert.deepEqual(Object.keys(merged.deleted).sort(), [id, picture.id].sort())
  assert.equal(merged.deleted[id].drive, 'trash')
  assert.ok(!canonical(merged).includes('gala'))
  // Deleting forever on either device wins over the Trash.
  deleteLook(b, clockFor(2, b), id)
  assert.equal(mergeJournals(merged, b).deleted[id].drive, 'forever')
})

test('About Me keeps both texts, and an accepted memory can be edited and deleted', () => {
  const { journal, clock } = newDocument()
  assert.equal(journal.about.remember.value, false)
  setRemember(journal, clock, true)
  const id = addMemory(journal, clock, 'Prefers flat shoes')
  const a = copy(journal), b = copy(journal)
  writeAboutMe(a, clockFor(1, a), 'I like navy.')
  writeAboutMe(b, clockFor(2, b), 'I cycle to work.')
  changeMemory(b, clockFor(2, b), id, 'Prefers flat shoes at work')
  let merged = mergeJournals(a, b)
  assert.equal(aboutText(merged), 'I cycle to work.\n\nI like navy.')
  assert.equal(memories(merged)[0].text, 'Prefers flat shoes at work')
  remove(merged, clockFor(1, merged), id)
  merged = mergeJournals(merged, b)
  assert.deepEqual(memories(merged), [])
  assert.throws(() => changeMemory(merged, clock, id, 'Back'), { code: 'GONE' })
})

test('preferences follow the latest choice', () => {
  const { journal } = newDocument()
  assert.equal(preference(journal, 'clarity'), 'balanced')
  assert.equal(preference(journal, 'drivePhotos'), null)
  const a = copy(journal), b = copy(journal)
  setPreference(a, clockFor(1, a), 'clarity', 'compact')
  b.prefs.clarity = { value: 'detail', at: clockFor(2, a).tick() }
  assert.equal(preference(mergeJournals(a, b), 'clarity'), 'detail')
})

test('a setting of a newer version is kept and merged by one that does not know it', () => {
  const { journal } = newDocument(), a = copy(journal), b = copy(journal)
  a.prefs.somethingNew = { value: 'first', at: clockFor(1, a).tick() }
  b.prefs.somethingNew = { value: 'second', at: clockFor(2, a).tick() }
  setPreference(b, clockFor(2, b), 'clarity', 'compact')
  for (const merged of [mergeJournals(a, b), mergeJournals(b, a)]) {
    validate(merged)
    assert.equal(merged.prefs.somethingNew.value, 'second')
    assert.equal(preference(merged, 'clarity'), 'compact')
  }
})

// A journal with every kind of record, as the next packages will write it.
function complete() {
  const { journal, clock } = newDocument(), [first, second] = [photo(), photo()]
  const look = addLook(journal, clock, { photos: [first, { ...second, ai: true }] })
  const standard = uuid(), chat = uuid(), message = uuid(), chatOnly = uuid()
  const wording = clock.tick()
  journal.standards[standard] = { text: 'Colors work together', created: 1, at: wording }
  journal.ratings[standard + '.' + first.id] = { value: 4, by: 'ai', standard: wording, at: clock.tick(), model: 'example' }
  journal.conversations[chat] = { created: 2, title: { value: 'Shoes', at: clock.tick() }, useAbout: { value: true, at: clock.tick() }, messages: {
    [message]: { role: 'user', text: 'Which shoes?', at: clock.tick(), photos: [{ id: first.id, width: 1080, height: 1440, look }, { id: chatOnly, width: 1080, height: 1440 }] },
    [uuid()]: { role: 'assistant', text: 'The loafers.', at: clock.tick(), model: 'example', stopped: true },
  } }
  journal.keys.openai = { value: null, at: clock.tick() }
  return { journal, clock, look, first, second, standard, chat, message }
}

test('every kind of record is valid, and a rating a person corrects outranks an estimate', () => {
  const { journal, standard, first, chat, message, look } = complete()
  validate(journal)
  const a = copy(journal), b = copy(journal), key = standard + '.' + first.id
  Object.assign(a.ratings[key], { value: 2, by: 'person', at: clockFor(1, a).tick() })
  delete a.ratings[key].model
  Object.assign(b.ratings[key], { value: 5, at: createClock(device(2), latestStamp(a)).tick() })
  assert.equal(mergeJournals(b, a).ratings[key].value, 2)
  // Also over a new estimate for another wording, which it is then too old for.
  const wording = clockFor(2, b).tick()
  Object.assign(b.standards[standard], { text: 'Colors match', at: wording })
  Object.assign(b.ratings[key], { value: 3, standard: wording, at: clockFor(2, b).tick() })
  assert.deepEqual([mergeJournals(b, a).ratings[key], mergeJournals(a, b).ratings[key]], [a.ratings[key], a.ratings[key]])
  assert.notEqual(a.ratings[key].standard, mergeJournals(b, a).standards[standard].at)
  // Deleting a standard, message or look removes what depends on it.
  remove(a, clockFor(1, a), standard, message)
  let merged = mergeJournals(a, b)
  assert.deepEqual([merged.standards, merged.ratings], [{}, {}])
  assert.equal(Object.keys(merged.conversations[chat].messages).length, 1)
  deleteLook(b, clockFor(2, b), look)
  merged = mergeJournals(a, b)
  assert.deepEqual(allPhotos(merged), [])
})

test('refuses damaged, unknown and newer data', () => {
  const cases = [
    s => { s.journal.extra = 1 }, s => { delete s.journal.keys }, s => { s.journal.looks['x'] = {} },
    s => { s.journal.looks[s.look].date = '2026-02-30' }, s => { s.journal.looks[s.look].liked = 1 },
    s => { s.journal.looks[s.look].photos[s.first.id].sha256 = 'x' }, s => { s.journal.looks[s.look].photos[s.second.id].ai = false },
    s => { s.journal.looks[s.look].photos[s.first.id].size = LIMITS.photoBytes + 1 },
    s => { s.journal.looks[uuid()] = copy(s.journal.looks[s.look]) }, ...[{ value: {} }, { value: 'x'.repeat(201) }, { value: 1, more: 1 }].map(item => s => { s.journal.prefs.color = { at: s.clock.tick(), ...item } }),
    s => { s.journal.prefs['a color'] = { value: 1, at: s.clock.tick() } },
    s => { s.journal.prefs.chatLimit = { value: 0, at: s.clock.tick() } },
    ...[0, 1441, 1.5, '2', null].map(value => s => { s.journal.prefs.lockMinutes = { value, at: s.clock.tick() } }), s => { s.journal.prefs.autoLock = { value: 0, at: s.clock.tick() } }, s => { s.journal.about.text = 'text' },
    s => { s.journal.ratings[uuid() + '.' + s.first.id] = Object.values(s.journal.ratings)[0] },
    s => { Object.values(s.journal.ratings)[0].value = 6 }, s => { s.journal.conversations[s.chat].messages[s.message].role = 'system' },
    s => { s.journal.keys.openai.value = '' }, s => { s.journal.deleted[uuid()] = { at: 'x', drive: 'trash' } },
    s => { s.journal.access.keyslot.iterations = 1 }, s => { s.journal.looks = new Map() },
  ]
  for (const damage of cases) {
    const state = complete()
    damage(state)
    assert.throws(() => validate(state.journal), { code: 'INVALID_JOURNAL' }, damage.toString())
  }
  const { journal } = complete()
  assert.throws(() => validate({ ...journal, format: FORMAT + 1, anything: true }), { code: 'NEWER_FORMAT' })
  assert.deepEqual([isDate('2024-02-29'), isDate('2025-02-29'), isDate('26-1-1'), isDate(null)], [true, false, false, false])
})

test('limits what a person can add', () => {
  const { journal, clock } = newDocument()
  assert.throws(() => addLook(journal, clock, { photos: [] }), { code: 'NO_PHOTO' })
  assert.throws(() => addLook(journal, clock, { note: 'x'.repeat(LIMITS.note + 1), photos: [photo()] }), { code: 'TOO_LONG' })
  const id = addLook(journal, clock, { photos: Array.from({ length: LIMITS.photosPerLook }, () => photo()) })
  assert.throws(() => addPhoto(journal, clock, id, photo()), { code: 'FULL' })
  assert.throws(() => changeLook(journal, clock, id, { date: '' }), { code: 'DATE' })
  assert.throws(() => changeLook(journal, clock, uuid(), { liked: true }), { code: 'GONE' })
})

// Random edits on four devices that exchange versions in any order. Whatever
// happens, combining is commutative, associative and repeatable.
function randomSource(seed) {
  return max => { seed = seed * 1103515245 + 12345 & 0x7fffffff; return (seed >> 8) % max }
}
function randomEdit(random, journal, clock) {
  const looks = Object.keys(journal.looks), id = looks[random(looks.length || 1)]
  const memory = Object.keys(journal.about.memories)[0], standard = Object.keys(journal.standards)[0], chat = Object.keys(journal.conversations)[0]
  const word = 'word' + random(1000)
  const actions = [
    () => addLook(journal, clock, { note: word, date: '2026-01-0' + (1 + random(9)), photos: [photo(word)] }),
    () => writeAboutMe(journal, clock, word),
    () => addMemory(journal, clock, word),
    () => setPreference(journal, clock, 'driveDelete', ['forever', 'trash'][random(2)]),
    () => { journal.standards[uuid()] = { text: word, created: 1, at: clock.tick() } },
    () => { journal.conversations[uuid()] = { created: 1, title: { value: word, at: clock.tick() }, useAbout: { value: true, at: clock.tick() }, messages: {} } },
    () => id && writeNote(journal, clock, id, word),
    () => id && changeLook(journal, clock, id, { liked: Boolean(random(2)), date: '2026-02-0' + (1 + random(9)) }),
    () => id && Object.keys(journal.looks[id].photos).length < LIMITS.photosPerLook && addPhoto(journal, clock, id, photo(word)),
    () => id && deleteLook(journal, clock, id),
    () => memory && (random(2) ? changeMemory(journal, clock, memory, word) : remove(journal, clock, memory)),
    () => standard && remove(journal, clock, standard),
    () => {
      const [item] = allPhotos(journal)
      if (standard && item) journal.ratings[standard + '.' + item.id] = { value: 1 + random(5), by: ['ai', 'person'][random(2)],
        standard: journal.standards[standard].at, at: clock.tick() }
    },
    () => { if (chat) journal.conversations[chat].messages[uuid()] = { role: 'user', text: word, at: clock.tick() } },
  ]
  actions[random(actions.length)]()
}
test('random edits on four devices always end in the same journal', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = randomSource(seed), { journal } = newDocument()
    const devices = [1, 2, 3, 4].map(n => ({ journal: copy(journal), clock: clockFor(n, journal) }))
    for (let step = 0; step < 40; step++) {
      const at = devices[random(4)]
      if (random(4)) randomEdit(random, at.journal, at.clock)
      else {
        const from = devices[random(4)]
        at.journal = mergeJournals(at.journal, copy(from.journal))
        at.clock.see(latestStamp(at.journal))
      }
      validate(at.journal)
    }
    const [a, b, c, d] = devices.map(item => item.journal)
    same(mergeJournals(a, b), mergeJournals(b, a), 'order, seed ' + seed)
    same(mergeJournals(mergeJournals(a, b), c), mergeJournals(a, mergeJournals(b, c)), 'grouping, seed ' + seed)
    same(mergeJournals(a, a), a, 'repeat, seed ' + seed)
    const all = mergeJournals(mergeJournals(a, b), mergeJournals(c, d))
    same(mergeJournals(all, b), all, 'nothing new, seed ' + seed)
  }
})

test('a message photo needs its size', () => {
  const { journal, clock } = newDocument(), message = crypto.randomUUID(), photo = { id: crypto.randomUUID(), width: 1080, height: 1440 }
  journal.conversations[crypto.randomUUID()] = { created: 1, title: { value: '', at: clock.tick() }, useAbout: { value: false, at: clock.tick() },
    messages: { [message]: { role: 'user', text: '', at: clock.tick(), photos: [photo] } } }
  validate(journal)
  delete photo.width
  assert.throws(() => validate(journal), { code: 'INVALID_JOURNAL' })
  photo.width = 1080
})

test('a message holds a picture made by AI and the photo it started from', () => {
  const { journal, clock } = newDocument(), chat = crypto.randomUUID(), size = { width: 1080, height: 1440 }
  const asked = { id: crypto.randomUUID(), ...size }, changed = { id: crypto.randomUUID(), ...size, ai: true, from: asked.id }, inspiration = { id: crypto.randomUUID(), ...size, ai: true }
  const add = (role, photos) => { journal.conversations[chat].messages[crypto.randomUUID()] = { role, text: '', at: clock.tick(), photos } }
  journal.conversations[chat] = { created: 1, title: { value: '', at: clock.tick() }, useAbout: { value: false, at: clock.tick() }, messages: {} }
  add('user', [asked])
  add('assistant', [changed])
  add('assistant', [inspiration])
  validate(journal)
  same(mergeJournals(journal, structuredClone(journal)), journal)
  const refused = change => { const copy = structuredClone(journal); change(Object.values(copy.conversations[chat].messages)[1].photos[0]); assert.throws(() => validate(copy), { code: 'INVALID_JOURNAL' }) }
  refused(photo => { delete photo.ai })
  refused(photo => { photo.from = photo.id })
  refused(photo => { photo.from = 'photo' })
})

test('only a photo of a look has a date', () => {
  const { journal, clock } = newDocument(), photo = { id: crypto.randomUUID(), width: 3, height: 4, size: 5, sha256: 'a'.repeat(64) }
  const look = addLook(journal, clock, { date: '2026-05-01', photos: [photo] })
  assert.equal(wornOn(journal, { id: photo.id, look }), '2026-05-01')
  assert.equal(wornOn(journal, { id: crypto.randomUUID() }), undefined)
  deleteLook(journal, clock, look)
  assert.equal(wornOn(journal, { id: photo.id, look }), undefined)
})

test('a new text without the one it started from is refused and changes nothing', () => {
  const { journal, clock } = newDocument(), id = addLook(journal, clock, { note: 'Linen', photos: [photo()] })
  writeAbout(journal, clock, 'I like navy.', '')
  const before = copy(journal)
  assert.throws(() => changeLook(journal, clock, id, { note: 'Silk' }), TypeError)
  assert.throws(() => writeAbout(journal, clock, 'I cycle.'), TypeError)
  same(journal, before)
  changeLook(journal, clock, id, { liked: true }) // needs no text
  assert.equal(listLooks(journal)[0].liked, true)
})
