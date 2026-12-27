// Trends: a person's own standards and the ratings of their looks. One look
// counts once, through one of its photos. docs/trends.md explains the rules.
import { listLooks, newId, remove } from './edit.mjs'
import { LIMITS, failure } from './model.mjs'

// The journal keeps one text, such as “Formality, 1 = loungewear, 5 = black
// tie”. Screens show its three parts. Splitting and joining never changes it.
const PARTS = /^([\s\S]*?)(?:, 1 = ([\s\S]*?))?(?:, 5 = ([\s\S]*))?$/
export function splitStandard(text) {
  const [, name, low = '', high = ''] = PARTS.exec(text)
  return { name, low, high }
}
export const joinStandard = ({ name, low = '', high = '' }) =>
  name.trim() + (low.trim() ? ', 1 = ' + low.trim() : '') + (high.trim() ? ', 5 = ' + high.trim() : '')

// Ratings are about clothes. This list only catches plain cases early and
// without cost. A part of the body alone is no reason: “How warm it keeps my
// legs” is about clothes. The instructions for AI cover the rest, see src/ai/rate.mjs.
const PERSON = [
  /\b(?:over|under)weight\b|\bbody[- ](?:shape|weight|size|type|fat)\b|\bmy (?:own )?(?:body|figure|weight|shape|belly|tummy|stomach|curves)\b|\bhow fat\b/i,
  /\b(?:slimming|slender(?:ness)?|flattering|attractive(?:ness)?|sexy|sexiness|good[- ]looking)\b/i,
  /\b(?:fat|thin|slim|skinny|slender|heavy|big|curvy|tall|pretty|beautiful|ugly|young|old) (?:do |does |did )?(?:i|we|she|he|they) (?:am|are|is|looks?|seems?|appears?)\b/i,
  /\b(?:i|me|we|she|he|they) (?:look |looks |seem |seems |appear )?(?:fat|thin|slim|skinny|slender|heavy|curvy|tall|pretty|beautiful|ugly|young|old)(?:n?er)?\b/i,
  /[显顯][瘦胖高]|瘦不瘦|胖不胖|遮(?:肚|肉|胖)|身材|体重|體重|体型|體型|胖瘦|性感|颜值|顏值|漂亮不漂亮/,
]
export const isAboutPerson = text => PERSON.some(words => words.test(text))
export const PERSON_TEXT = 'Trends rates clothes, not bodies. Try how relaxed, colorful or dressed up an outfit is.'

// Editing. Call these inside store.update((journal, clock) => …).
function checked(text) {
  if (!text.trim() || !splitStandard(text).name.trim()) throw failure('STANDARD', 'Write what you want to rate.')
  if (text.length > LIMITS.standard) throw failure('TOO_LONG', 'Use ' + LIMITS.standard + ' characters or fewer in all.')
  if (isAboutPerson(text)) throw failure('PERSON', PERSON_TEXT)
  return text
}
function find(journal, id) {
  if (!Object.hasOwn(journal.standards, id)) throw failure('GONE', 'This trend was deleted.')
  return journal.standards[id]
}
export function addStandard(journal, clock, text, id = newId(), created = Date.now()) {
  journal.standards[id] = { text: checked(text), created, at: clock.tick() }
  return id
}
// Another wording gets a new stamp. That alone marks its ratings as outdated.
export function changeStandard(journal, clock, id, text) {
  const item = find(journal, id)
  if (item.text !== text) Object.assign(item, { text: checked(text), at: clock.tick() })
}
// Its ratings go with it, on every device.
export const deleteStandard = (journal, clock, id) => remove(journal, clock, id)

// standard: the stamp of the wording that was sent. The person can edit the
// standard, delete the look or rate it by hand while AI answers. Returns
// whether the rating was kept.
export function rateByAI(journal, clock, id, photo, { value, model, standard }) {
  const key = id + '.' + photo, old = journal.ratings[key]
  const own = Object.values(journal.looks).find(look => Object.hasOwn(look.photos, photo))
  if (!journal.standards[id] || !own || own.photos[photo].ai) return false
  if (old && (old.by === 'person' || old.standard > standard)) return false
  journal.ratings[key] = { value, by: 'ai', standard, at: clock.tick(), ...(model ? { model } : {}) }
  return true
}
// value: 1 to 5, or null to leave this look out.
export function rateByHand(journal, clock, id, photo, value) {
  const { at } = find(journal, id)
  if (!Object.values(journal.looks).some(look => Object.hasOwn(look.photos, photo))) throw failure('GONE', 'This look was deleted.')
  journal.ratings[id + '.' + photo] = { value, by: 'person', standard: at, at: clock.tick() }
}
// After a small change of the wording: the person says that the ratings still
// fit. They keep their own stamp, so that a later one still counts as later.
export function keepRatings(journal, id) {
  const { at } = find(journal, id)
  for (const [key, item] of Object.entries(journal.ratings)) {
    if (key.startsWith(id + '.') && item.standard !== at) item.standard = at
  }
}

// Reading
export const listStandards = journal => Object.entries(journal.standards).map(([id, item]) => ({ id, ...item, ...splitStandard(item.text) }))
  .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))

// By hand comes first, also for an earlier wording, as when journals combine.
const rank = rating => !rating ? 0 : rating.by === 'person' ? 3 : rating.outdated ? 1 : 2

// Every look that can be rated, newest first:
// {look, date, photo, rating: null or {value, by, outdated}}. Pictures made by
// AI are never rated, so a look with nothing else is not here.
export function ratedLooks(journal, id) {
  const standard = journal.standards[id]
  return !standard ? [] : listLooks(journal).flatMap(look => {
    const photos = look.photos.filter(photo => !photo.ai).map(photo => {
      const item = journal.ratings[id + '.' + photo.id]
      return { photo, at: item?.at, rating: item ? { value: item.value, by: item.by, outdated: item.standard !== standard.at } : null }
    })
    // The first photo stands for the look, unless another one has a better rating.
    const [best] = photos.sort((a, b) => rank(b.rating) - rank(a.rating) || (a.rating?.by === 'person' ? b.at > a.at ? 1 : -1 : 0))
    return best ? [{ look: look.id, date: look.date, photo: best.photo, rating: best.rating }] : []
  })
}
// What AI could rate now. A rating by hand stays, whatever its wording.
export const isOpen = ({ rating }) => !rating || rating.by === 'ai' && rating.outdated
// Asked again right before a photo is sent. standard: the stamp of the wording.
export function canRate(journal, id, look, photo, standard) {
  const rating = journal.ratings[id + '.' + photo]
  return journal.standards[id]?.at === standard && Object.hasOwn(journal.looks[look]?.photos ?? {}, photo) &&
    (!rating || rating.by === 'ai' && rating.standard !== standard)
}
export const isCurrent = ({ rating }) => Boolean(rating) && !rating.outdated
export const hasValue = row => isCurrent(row) && row.rating.value !== null

// Up to three looks from the beginning, the middle and the end.
export function trial(rows, count = 3) {
  if (rows.length <= count) return rows
  return Array.from({ length: count }, (_, i) => rows[Math.round(i * (rows.length - 1) / (count - 1))])
}

// One average says little about one or two looks.
const ENOUGH = 3
// Months with current ratings, oldest first: [{month, count, average}]. average
// is null with fewer than ENOUGH looks.
export function months(rows) {
  const found = Map.groupBy(rows.filter(hasValue), row => row.date.slice(0, 7))
  return [...found].map(([month, items]) => ({ month, count: items.length,
    average: items.length < ENOUGH ? null : items.reduce((sum, row) => sum + row.rating.value, 0) / items.length }))
    .sort((a, b) => a.month.localeCompare(b.month))
}
