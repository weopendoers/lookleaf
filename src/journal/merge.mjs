// Combine two versions of one journal. The result does not depend on the order
// or on how often versions are combined, so devices agree without a shared
// history and without asking anyone. docs/data.md lists the rules.
import { canonical, validate } from './model.mjs'
import { mergeText } from './text.mjs'

const settle = (a, b) => canonical(a) >= canonical(b) ? a : b
const latest = (a, b) => a.at === b.at ? settle(a, b) : a.at > b.at ? a : b

function tables(a, b, combine) {
  const result = { ...a }
  for (const [id, item] of Object.entries(b)) result[id] = Object.hasOwn(a, id) ? combine(a[id], item) : item
  return result
}

function mergeLook(a, b) {
  const field = name => a.at[name] === b.at[name] ? [settle(a[name], b[name]), a.at[name]] :
    a.at[name] > b.at[name] ? [a[name], a.at[name]] : [b[name], b.at[name]]
  const [date, dateAt] = field('date'), [liked, likedAt] = field('liked')
  return { created: Math.min(a.created, b.created), date, liked, note: mergeText(a.note, b.note),
    photos: tables(a.photos, b.photos, settle), at: { date: dateAt, liked: likedAt } }
}

// The person's own rating outranks any estimate, whatever its wording. Of two by
// the person, the later one counts. Of two estimates, the one for the newer
// wording. Keeping a rating after a new wording changes only `standard`.
function mergeRating(a, b) {
  if (a.by !== b.by) return a.by === 'person' ? a : b
  for (const field of a.by === 'person' ? ['at', 'standard'] : ['standard', 'at']) {
    if (a[field] !== b[field]) return a[field] > b[field] ? a : b
  }
  return settle(a, b)
}

const mergeConversation = (a, b) => ({ created: Math.min(a.created, b.created), title: latest(a.title, b.title),
  useAbout: latest(a.useAbout, b.useAbout), messages: tables(a.messages, b.messages, settle) })

const mergeDeletion = (a, b) => ({ at: a.at < b.at ? a.at : b.at,
  drive: a.drive === 'forever' || b.drive === 'forever' ? 'forever' : 'trash' })

// Deleting always wins. Nothing that names a deleted record may stay.
export function withoutDeleted(journal) {
  const { deleted } = journal
  const left = value => Object.fromEntries(Object.entries(value).filter(([id]) => !Object.hasOwn(deleted, id)))
  const looks = Object.fromEntries(Object.entries(left(journal.looks)).map(([id, look]) => [id, { ...look, photos: left(look.photos) }]))
  const photos = new Set(Object.values(looks).flatMap(look => Object.keys(look.photos)))
  const standards = left(journal.standards)
  const ratings = Object.fromEntries(Object.entries(journal.ratings).filter(([key]) => {
    const [standard, photo] = key.split('.')
    return Object.hasOwn(standards, standard) && photos.has(photo)
  }))
  const conversations = Object.fromEntries(Object.entries(left(journal.conversations))
    .map(([id, item]) => [id, { ...item, messages: left(item.messages) }]))
  return { ...journal, looks, standards, ratings, conversations,
    about: { ...journal.about, memories: left(journal.about.memories) } }
}

export function mergeJournals(a, b) {
  const merged = withoutDeleted({
    format: a.format,
    looks: tables(a.looks, b.looks, mergeLook),
    prefs: tables(a.prefs, b.prefs, latest),
    about: { text: mergeText(a.about.text, b.about.text), remember: latest(a.about.remember, b.about.remember),
      memories: tables(a.about.memories, b.about.memories, latest) },
    standards: tables(a.standards, b.standards, latest),
    ratings: tables(a.ratings, b.ratings, mergeRating),
    conversations: tables(a.conversations, b.conversations, mergeConversation),
    keys: tables(a.keys, b.keys, latest),
    deleted: tables(a.deleted, b.deleted, mergeDeletion),
    access: latest(a.access, b.access),
  })
  validate(merged)
  return merged
}
