// Runs ratings for one standard. A run belongs to the open journal, like a
// reply in Chat, so it goes on while the person looks at something else and
// ends when the journal locks. Every finished rating is saved at once.
import { askOpenAI } from '../../ai/ask.mjs'
import { copyForAI } from '../../ai/photo-copy.mjs'
import { ratingRequest } from '../../ai/rate.mjs'
import { runRatings } from '../../ai/rate-run.mjs'
import { MODEL } from '../../ai/models.mjs'
import { readKey } from '../../journal/keys.mjs'
import { canRate, rateByAI, splitStandard } from '../../journal/standards.mjs'
import { LOCKS } from '../../names.mjs'
import { countRequest } from '../settings/usage.mjs'

export const runName = id => 'trend:' + id

// What the last run came to, until the next one or the lock. Never stored.
const runs = new WeakMap() // store: Map of standard: {state, standard, skipped}
export function lastRun(store, id) { return runs.get(store)?.get(id) ?? null }
export function forgetRun(store, id) { runs.get(store)?.delete(id) }

// Photos without a usable answer for this wording go last, so that they cannot
// block the rest.
export function inOrder(store, id, rows) {
  const skipped = skippedBy(store, id)
  return [...rows.filter(row => !skipped.has(row.photo.id)), ...rows.filter(row => skipped.has(row.photo.id))]
}
export function skippedBy(store, id) {
  const last = lastRun(store, id)
  return last?.standard === store.get().standards[id]?.at ? last.skipped : new Set()
}

const ended = (code, message) => Object.assign(new Error(message), { code })
// Two tabs must not both pay for one photo. Both are the same browser, so a
// lock is enough. Two devices can still do it, see docs/trends.md.
const alone = (id, work) => navigator.locks ? navigator.locks.request(LOCKS.trend(id), { ifAvailable: true }, lock => lock ? work() : null) : work()

// rows: from ratedLooks. trusted: see rate-run.mjs. Returns false if this
// standard is being rated already.
export function startRating(app, id, rows, key, { trusted = false } = {}) {
  const { store, vault, replies } = app
  if (replies.get(runName(id))?.running) return false
  const { text, at: standard } = store.get().standards[id], parts = splitStandard(text)
  const memory = runs.get(store) ?? new Map(), skipped = new Set(skippedBy(store, id))
  // Set before the start, so that the progress never shows an earlier run.
  const item = { state: { total: rows.length, done: 0 }, standard, skipped }
  runs.set(store, memory.set(id, item))
  return replies.start(runName(id), async ({ signal, show }) => {
    const state = await alone(id, () => runRatings({
      items: rows, signal, trusted,
      wanted: ({ look, photo }) => canRate(store.get(), id, look, photo.id, standard),
      async prepare({ photo }) {
        let blob
        try { blob = await vault.photo(photo.id) } catch (error) { if (error.code !== 'CORRUPT_PHOTO') throw error }
        if (!blob) skipped.add(photo.id)
        return blob ? ratingRequest(parts, await copyForAI(blob, signal)) : null
      },
      async ask(request) {
        // A run can take minutes. A key that was removed meanwhile, here or on
        // another device, is not used again.
        if (await readKey(app) !== key) throw ended('KEY_CHANGED', 'Rating ended because your OpenAI key was removed or changed.')
        const count = await countRequest(vault), result = await askOpenAI(request, key, { signal })
        await count(result)
        return result
      },
      save: ({ photo }, value) => store.update((journal, clock) => rateByAI(journal, clock, id, photo.id, { value, model: MODEL, standard })),
      changed(now) { item.state = now; show(now.done + ' of ' + now.total) },
    }))
    for (const { photo } of state?.failed ?? []) skipped.add(photo.id)
    item.state = state ?? { ...item.state, end: ended('OTHER_TAB', 'These looks are being rated in another tab.') }
  })
}
