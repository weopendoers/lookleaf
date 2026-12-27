// Questions that were not sent yet. Each conversation has its own, and so has a
// new one (conversation: null). All of them are in the one draft of kind 'chat',
// which other tabs use too. So every write reads it first and changes only the
// question of this box.
//
// {id, conversation, text, useAbout, photos, saved, order, without, wish?, trying?,
//  other?, editing?, fresh?}
// id becomes the ID of the message, so a question that was sent is known by it.
// photos have a blob. saved are photos of looks, which the journal keeps.
// order: the IDs of both. without: photos of the last question that stay out.
// trying: a wish that waits for its photo. other: the words of the question while
// text holds a wish. editing: [{id, photo, steps}], the covers and crops that
// are not finished. Each time one is begun it has a new ID.
// Still there afterwards, it was not finished, and the photo must not go out.
// fresh: it has just come from another screen, so it is not “back”.
import { MAX_PHOTOS } from '../../ai/request.mjs'
import { createDraft } from '../../draft.mjs'
import { hasConversation } from '../../journal/conversations.mjs'
import { newId } from '../../journal/edit.mjs'

const KIND = 'chat'
// store: IDs of the questions that this page has kept or shown since the journal
// was opened. Only another one is “back”, after a refresh, a lock or a new start.
const known = new WeakMap()
function remember(store, id) {
  if (!known.has(store)) known.set(store, new Set())
  const ids = known.get(store), before = ids.has(id)
  ids.add(id)
  return before
}
// The message that a question became, or true if it was deleted since.
export function sentAs(journal, id) {
  if (Object.hasOwn(journal.deleted, id)) return true
  return Object.values(journal.conversations).find(item => Object.hasOwn(item.messages, id))?.messages[id] ?? null
}
const hasContent = item => Boolean(item.text.trim() || item.order.length || Object.hasOwn(item, 'wish') || item.other)

async function readAll({ vault, store }) {
  const kept = await vault.draft(KIND), journal = store.get()
  if (!kept || !journal) return []
  return (kept.data.questions ?? []).filter(item => !sentAs(journal, item.id))
    // Without its conversation, it becomes a new question.
    .map(item => ({ ...item, ...(item.editing ? { editing: [item.editing].flat().map(edit => ({ ...edit, id: edit.id ?? edit.photo })) } : {}), conversation: hasConversation(journal, item.conversation) ? item.conversation : null,
      photos: kept.photos.filter(photo => item.order.includes(photo.id) || item.wish === photo.id) }))
    .filter(item => hasContent(item) || item.editing || (item.conversation ? item.without.length : !item.useAbout))
}
function writeAll({ vault }, all) {
  if (!all.length) return vault.removeDraft(KIND)
  return vault.saveDraft(KIND, { data: { questions: all.map(({ photos, ...item }) => item) },
    photos: [...new Map(all.flatMap(item => item.photos).map(photo => [photo.id, photo])).values()] })
}

// id(): the ID of the question in this box. read(): the question, or null if
// nothing is worth keeping. stored(question) runs once the draft has it, or with
// null once it is sent or gone. settled: IDs of covers and crops that are
// finished or no longer wanted here. Used like createDraft, but load and finish differ.
export function createUnfinished(app, { conversation, id, read, settled = new Set(), stored = () => {} }) {
  const others = async () => (await readAll(app)).filter(item => item.id !== id())
  // What another tab has begun to cover in the same question stays, also if this
  // tab knows nothing of it.
  const begun = (item, own) => (item?.editing ?? []).filter(({ id }) => !settled.has(id) && !own?.editing?.some(edit => edit.id === id))
  const draft = createDraft({ kind: KIND, signal: app.signal, read, vault: {
    async saveDraft(kind, own) {
      const all = await readAll(app), editing = [...own.editing ?? [], ...begun(all.find(item => item.id === own.id), own)]
      await writeAll(app, [...all.filter(item => item.id !== own.id), { ...own, ...(editing.length ? { editing } : {}) }])
      remember(app.store, own.id)
      stored(own)
    },
    async removeDraft() {
      const all = await readAll(app), old = all.find(item => item.id === id()), editing = begun(old)
      await writeAll(app, [...all.filter(item => item !== old), ...(editing.length ? [{ ...old, text: '', editing }] : [])])
      stored(null)
    },
  } })
  return {
    changed: draft.changed, resume: draft.resume,
    get saved() { return draft.saved },
    // The latest question for this place, or null. back: it is from before.
    async load() {
      const own = (await readAll(app)).findLast(item => item.conversation === conversation)
      return own ? { ...own, back: !remember(app.store, own.id) && !own.fresh } : null
    },
    // All covers and crops that are not finished in this place, also from another tab.
    editing: async () => (await readAll(app)).filter(item => item.id === id() || item.conversation === conversation).flatMap(item => item.editing ?? []),
    // save(extras) passes extras to store.update. Only this question is finished.
    finish: save => draft.finish(save && (async () => {
      const rest = await others()
      await save(rest.length ? {} : { clearDraft: KIND })
      stored(null)
      // If this fails, sentAs() still knows that the question was sent.
      if (rest.length) await writeAll(app, rest).catch(() => {})
    })),
  }
}

// The conversations that have a question waiting.
export const unfinishedPlaces = async app => new Set((await readAll(app)).filter(hasContent).map(item => item.conversation))

// For Add a look: photos from preparePhoto join the new question in Chat. If
// they do not fit there, they start one of their own, and the other one waits.
// Once this resolves they are safe. If it fails, nothing has changed.
export async function handOver(app, photos) {
  const all = await readAll(app), own = all.findLast(item => !item.conversation), fresh = !own || !hasContent(own)
  const added = photos.filter(photo => !own?.order.includes(photo.id)), ids = added.map(photo => photo.id)
  const fits = own && !Object.hasOwn(own, 'wish') && !own.trying && own.order.length + added.length <= MAX_PHOTOS
  const next = fits ? { ...own, order: [...own.order, ...ids], photos: [...own.photos, ...added], fresh }
    : { id: newId(), conversation: null, text: '', useAbout: own?.useAbout ?? true, order: photos.map(photo => photo.id), photos, saved: [], without: [], fresh: true }
  await writeAll(app, [...all.filter(item => item !== own || !fits), next])
}
