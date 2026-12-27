import assert from 'node:assert/strict'
import test from 'node:test'
import { addLook, deleteLook } from '../src/journal/edit.mjs'
import { createClock, latestStamp } from '../src/journal/clock.mjs'
import { mergeJournals } from '../src/journal/merge.mjs'
import { validate } from '../src/journal/model.mjs'
import { addStandard, changeStandard, deleteStandard, hasValue, isAboutPerson, isOpen, joinStandard, keepRatings, listStandards, months, rateByAI, rateByHand, ratedLooks, splitStandard, trial } from '../src/journal/standards.mjs'
import { device, newDocument, photo } from './fixtures/journal.mjs'

const FORMALITY = 'Formality, 1 = loungewear, 5 = black tie'
const plain = ({ blob, ...rest }) => rest
function start(days = ['2026-05-01', '2026-05-02', '2026-06-03']) {
  const { journal, clock } = newDocument(), photos = days.map(() => photo())
  days.forEach((date, i) => addLook(journal, clock, { date, photos: [plain(photos[i])], created: i }))
  const id = addStandard(journal, clock, FORMALITY)
  return { journal, clock, id, photos, at: () => journal.standards[id].at }
}
const other = (journal, n = 2) => ({ journal: structuredClone(journal), clock: createClock(device(n), latestStamp(journal)) })

test('a standard is one text in three parts, and splitting never changes it', () => {
  assert.deepEqual(splitStandard(FORMALITY), { name: 'Formality', low: 'loungewear', high: 'black tie' })
  for (const text of [FORMALITY, 'cozy', 'cozy, 1 = no', 'cozy, 5 = very', 'a, 1 = b, 1 = c, 5 = d, 5 = e', 'Two\nlines, 1 = x']) {
    assert.equal(joinStandard(splitStandard(text)), text)
  }
  assert.equal(joinStandard({ name: ' Color ', low: ' ', high: ' many ' }), 'Color, 5 = many')
})

test('several standards, vague ones too, but none that is empty, too long or about a person', () => {
  const { journal, clock, id } = start([])
  addStandard(journal, clock, 'cozy', undefined, Date.now() + 1)
  assert.deepEqual(listStandards(journal).map(item => item.name), ['Formality', 'cozy'])
  for (const [text, code] of [['  ', 'STANDARD'], [', 1 = a', 'STANDARD'], ['x'.repeat(501), 'TOO_LONG'], ['How slim I look', 'PERSON']]) {
    assert.throws(() => addStandard(journal, clock, text), { code })
    assert.throws(() => changeStandard(journal, clock, id, text), { code })
  }
  validate(journal)
  deleteStandard(journal, clock, id)
  assert.equal(listStandards(journal).length, 1)
  assert.throws(() => changeStandard(journal, clock, id, 'New'), { code: 'GONE' })
})

test('plain questions about a person are recognized, and words about clothes are not', () => {
  for (const text of ['Slimming, 1 = no, 5 = very', 'How fat do I look', 'Makes me look thinner', 'my body shape', 'Attractiveness', 'How sexy', 'body type', '显瘦', '顯瘦', '看起来瘦不瘦', '遮肚子', 'How old I look', 'How big I look', 'Does it hide my curves', 'How fat']) {
    assert.ok(isAboutPerson(text), text)
  }
  for (const text of [FORMALITY, 'Fabric weight, 1 = light, 5 = heavy', 'Slim cut or wide cut', 'Skinny jeans to wide legs', 'Warmth, 1 = for hot days, 5 = for snow', 'Silhouette, 1 = loose, 5 = sharp', 'Vintage, 1 = new, 5 = old', '正式程度', 'How warm it keeps my legs', 'How hot I get in it', 'Covers my chest and arms', 'Fits at my waist', 'Neckline close to my face', 'Handsome tailoring']) {
    assert.ok(!isAboutPerson(text), text)
  }
})

test('a look is open until AI or the person rates it', () => {
  const { journal, clock, id, photos, at } = start()
  assert.equal(ratedLooks(journal, id).filter(isOpen).length, 3)
  assert.ok(rateByAI(journal, clock, id, photos[0].id, { value: 2, model: 'mock', standard: at() }))
  assert.ok(rateByAI(journal, clock, id, photos[1].id, { value: null, standard: at() }))
  rateByHand(journal, clock, id, photos[2].id, 5)
  validate(journal)
  const rows = ratedLooks(journal, id)
  assert.deepEqual(rows.map(row => row.date), ['2026-06-03', '2026-05-02', '2026-05-01'])
  assert.deepEqual(rows.map(row => row.rating), [{ value: 5, by: 'person', outdated: false }, { value: null, by: 'ai', outdated: false }, { value: 2, by: 'ai', outdated: false }])
  assert.equal(rows.filter(isOpen).length, 0)
  assert.equal(rows.filter(hasValue).length, 2)
})

test('pictures made by AI are never rated, and a look counts once', () => {
  const { journal, clock, id, at } = start([])
  const made = { ...plain(photo()), ai: true }, first = plain(photo()), second = plain(photo())
  addLook(journal, clock, { photos: [made], date: '2026-05-01' })
  addLook(journal, clock, { photos: [{ ...plain(photo()), ai: true }, first, second], date: '2026-05-02' })
  assert.deepEqual(ratedLooks(journal, id).map(row => row.photo.id), [first.id])
  const ai = Object.entries(journal.looks).flatMap(([, look]) => Object.entries(look.photos)).filter(([, item]) => item.ai).map(([key]) => key)
  assert.equal(ai.length, 2)
  for (const key of ai) assert.equal(rateByAI(journal, clock, id, key, { value: 3, standard: at() }), false)
  // A rating of another photo, such as from another device, still counts for the look.
  rateByAI(journal, clock, id, second.id, { value: 4, standard: at() })
  assert.deepEqual(ratedLooks(journal, id).map(row => [row.photo.id, row.rating.value]), [[second.id, 4]])
})

test('another wording marks ratings as outdated and keeps them', () => {
  const { journal, clock, id, photos, at } = start()
  rateByAI(journal, clock, id, photos[0].id, { value: 2, standard: at() })
  rateByHand(journal, clock, id, photos[1].id, 4)
  const before = at()
  changeStandard(journal, clock, id, FORMALITY)
  assert.equal(at(), before)
  changeStandard(journal, clock, id, 'Formality, 1 = pajamas, 5 = black tie')
  const rows = ratedLooks(journal, id)
  assert.deepEqual(rows.map(row => row.rating?.outdated), [undefined, true, true])
  // AI may rate its own old one again. The person's stays.
  assert.deepEqual(rows.map(isOpen), [true, false, true])
  assert.equal(rateByAI(journal, clock, id, photos[1].id, { value: 1, standard: at() }), false)
  assert.ok(rateByAI(journal, clock, id, photos[0].id, { value: 1, standard: at() }))
  // A late answer for the old wording does not replace a newer one.
  assert.equal(rateByAI(journal, clock, id, photos[0].id, { value: 5, standard: before }), false)
  keepRatings(journal, id)
  validate(journal)
  assert.deepEqual(ratedLooks(journal, id).map(row => row.rating), [null, { value: 4, by: 'person', outdated: false }, { value: 1, by: 'ai', outdated: false }])
})

test('nothing is kept for a look or standard that is gone', () => {
  const { journal, clock, id, photos, at } = start(), standard = at()
  deleteLook(journal, clock, Object.keys(journal.looks)[0])
  assert.equal(rateByAI(journal, clock, id, photos[0].id, { value: 2, standard }), false)
  assert.throws(() => rateByHand(journal, clock, id, photos[0].id, 2), { code: 'GONE' })
  deleteStandard(journal, clock, id)
  assert.equal(rateByAI(journal, clock, id, photos[1].id, { value: 2, standard }), false)
  validate(journal)
})

test('two devices rate the same look: they agree, and a correction by hand wins', () => {
  const a = start(), b = other(a.journal), { id, photos } = a, standard = a.at()
  rateByAI(a.journal, a.clock, id, photos[0].id, { value: 2, standard })
  rateByAI(b.journal, b.clock, id, photos[0].id, { value: 4, standard })
  rateByHand(a.journal, a.clock, id, photos[1].id, 1)
  rateByAI(b.journal, b.clock, id, photos[1].id, { value: 5, standard })
  const one = mergeJournals(a.journal, b.journal), two = mergeJournals(b.journal, a.journal)
  assert.deepEqual(one.ratings, two.ratings)
  assert.equal(Object.keys(one.ratings).length, 2)
  assert.deepEqual(ratedLooks(one, id).find(row => row.photo.id === photos[1].id).rating, { value: 1, by: 'person', outdated: false })
})

test('the first looks to try come from the whole time', () => {
  const rows = Array.from({ length: 10 }, (_, i) => i)
  assert.deepEqual(trial(rows), [0, 5, 9])
  assert.deepEqual(trial([1, 2, 3, 4]), [1, 3, 4])
  assert.deepEqual(trial([1, 2]), [1, 2])
  assert.deepEqual(trial([]), [])
})

test('a month needs three ratings for an average', () => {
  const { journal, clock, id, photos, at } = start(['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-07-01'])
  ;[1, 2, 4].forEach((value, i) => rateByAI(journal, clock, id, photos[i].id, { value, standard: at() }))
  rateByAI(journal, clock, id, photos[3].id, { value: null, standard: at() })
  rateByAI(journal, clock, id, photos[4].id, { value: 5, standard: at() })
  assert.deepEqual(months(ratedLooks(journal, id)), [{ month: '2026-05', count: 3, average: 7 / 3 }, { month: '2026-07', count: 1, average: null }])
})

// Every way to combine three versions, in every order and grouping.
function combined(...versions) {
  const all = []
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map(order => order.map(i => versions[i % versions.length]))) {
    all.push(mergeJournals(mergeJournals(a, b), c), mergeJournals(a, mergeJournals(b, c)))
  }
  for (const one of all) assert.deepEqual(one.ratings, all[0].ratings)
  return all[0]
}
const later = clock => { for (let i = 0; i < 9; i++) clock.tick() }

test('a rating by hand wins on every device, whatever happened to the wording elsewhere', () => {
  const byAI = start(['2026-05-01']), { id, photos: [{ id: key }] } = byAI, rating = journal => ratedLooks(journal, id)[0].rating
  rateByAI(byAI.journal, byAI.clock, id, key, { value: 2, standard: byAI.at() })
  // The phone was not synced. By hand, before or after what the laptop does.
  for (const late of [false, true]) {
    const phone = other(byAI.journal, 2), kept = other(byAI.journal, 3), again = other(byAI.journal, 4)
    if (late) later(phone.clock)
    rateByHand(phone.journal, phone.clock, id, key, 5)
    if (!late) later(kept.clock)
    changeStandard(kept.journal, kept.clock, id, 'Formality, 1 = pajamas, 5 = black tie')
    keepRatings(kept.journal, id)
    assert.deepEqual(rating(kept.journal), { value: 2, by: 'ai', outdated: false })
    later(again.clock)
    changeStandard(again.journal, again.clock, id, 'Formality')
    rateByAI(again.journal, again.clock, id, key, { value: 1, standard: again.journal.standards[id].at })
    const merged = combined(phone.journal, kept.journal, again.journal)
    validate(merged)
    assert.deepEqual(rating(merged), { value: 5, by: 'person', outdated: true })
  }
})

test('keeping ratings does not make them newer than one made later', () => {
  const a = start(['2026-05-01', '2026-05-02']), { id, photos: [first, second] } = a, values = journal => ratedLooks(journal, id).map(row => row.rating.value)
  rateByHand(a.journal, a.clock, id, first.id, 3)
  rateByAI(a.journal, a.clock, id, second.id, { value: 2, standard: a.at() })
  const b = other(a.journal), before = structuredClone(a.journal)
  rateByHand(b.journal, b.clock, id, first.id, 5)
  later(a.clock)
  changeStandard(a.journal, a.clock, id, 'Formality')
  const c = other(a.journal, 3)
  rateByAI(c.journal, c.clock, id, second.id, { value: 4, standard: c.journal.standards[id].at })
  keepRatings(a.journal, id)
  assert.deepEqual(values(combined(a.journal, b.journal, c.journal)), [4, 5])
  // Kept ones survive a device that still has the wording before.
  assert.deepEqual(ratedLooks(combined(a.journal, before), id).map(row => row.rating), [{ value: 2, by: 'ai', outdated: false }, { value: 3, by: 'person', outdated: false }])
})

test('a rating by hand counts for its look, also if AI rated another photo of it', () => {
  const { journal, clock, id, at } = start([]), first = plain(photo()), second = plain(photo())
  addLook(journal, clock, { photos: [first, second], date: '2026-05-02' })
  rateByHand(journal, clock, id, second.id, 5)
  changeStandard(journal, clock, id, 'Formality')
  rateByAI(journal, clock, id, first.id, { value: 1, standard: at() })
  assert.deepEqual(ratedLooks(journal, id).map(row => row.rating), [{ value: 5, by: 'person', outdated: true }])
  rateByHand(journal, clock, id, first.id, 4)
  assert.equal(ratedLooks(journal, id)[0].rating.value, 4)
})
