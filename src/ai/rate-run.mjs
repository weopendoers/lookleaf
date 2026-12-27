// Rates several photos, each on its own. Every photo is sent at most once in a
// run, and nothing is ever sent again without a new tap. It knows no journal
// and no screen, so what it needs comes in as functions.
import { Problem } from './problems.mjs'
import { readRating } from './rate.mjs'

const AT_ONCE = 3
const IN_A_ROW = 3
// Problems with one photo. The others may still work. Anything else, such as a
// lost connection or an empty account, would only repeat itself.
const ONE_PHOTO = ['PHOTO', 'BLOCKED', 'EMPTY', 'REJECTED']
// The standard itself is not one to rate.
const REFUSED = { about_the_person: 'person', overall_score: 'score' }

// items    what to rate, one per photo
// wanted   (item) => still to be rated? Asked right before sending
// trusted  AI has rated by this wording before, so it is one to rate
// prepare  async (item) => a request, or null if the photo is not on this device
// ask      async (request) => what askOpenAI returns
// save     async (item, value) => false if it was not kept, such as after a
//          correction by hand meanwhile
// changed  (state) => {} after each photo
//
// Resolves to the state:
//   total, done     photos in this run, and how many are finished in any way
//   rated           ratings saved. unjudged: of these, how many without a number
//   failed          items without a usable answer
//   refused         of these, how many AI called no standard to rate
//   missing         photos that are not on this device
//   cost, unknown   dollars, and requests for which OpenAI reported no usage
//   end             null, or why the run ended early: 'stopped', 'person' (the
//                   standard is about a person), 'score' (it asks for an overall
//                   score), both only if no photo got a number, 'failing'
//                   (several photos in a row without a usable answer) or an
//                   error with a message
export async function runRatings({ items, wanted, prepare, ask, save, signal, trusted = false, changed = () => {} }) {
  const state = { total: items.length, done: 0, rated: 0, unjudged: 0, failed: [], refused: 0, missing: 0, cost: 0, unknown: 0, end: null }
  const waiting = items.values()
  let inARow = 0, refusal = null
  const over = () => { if (signal?.aborted) state.end ??= 'stopped'; return state.end !== null }

  // Returns whether this photo is finished, in any way.
  async function one(item) {
    if (!wanted(item)) return true
    let request
    try { request = await prepare(item) }
    catch (error) {
      if (!(error instanceof Problem)) throw error
      if (error.code === 'PHOTO') { state.failed.push(item); return true }
      state.end ??= error
      return false
    }
    if (over()) return false
    if (!wanted(item)) return true
    if (!request) { state.missing++; return true }
    const result = await ask(request)
    if (result.usage) state.cost += result.usage.cost
    else if (result.sent) state.unknown++
    if (result.state === 'stopped') { state.end ??= 'stopped'; return false }
    if (result.state === 'failed' && !ONE_PHOTO.includes(result.problem.code)) { state.end ??= result.problem; return false }
    const reply = result.state === 'done' ? readRating(result.text) : null
    if (!reply || REFUSED[reply.result]) {
      state.failed.push(item)
      // One such answer can be a mistake. The first photos, asked together, decide.
      if (reply) {
        refusal = REFUSED[reply.result]
        if (++state.refused >= AT_ONCE && !trusted) state.end ??= refusal
      }
      if (++inARow >= IN_A_ROW) state.end ??= 'failing'
      return true
    }
    inARow = 0
    if (reply.value !== null) trusted = true
    // Paid for, so it is kept even if the person stopped meanwhile.
    if (await save(item, reply.value) === false) return true
    state.rated++
    if (reply.value === null) state.unjudged++
    return true
  }
  async function work() {
    for (const item of waiting) {
      if (over()) return
      try { if (await one(item)) state.done++ }
      catch (error) { state.end ??= signal?.aborted ? 'stopped' : error }
      changed(state)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  if (refusal && !trusted) state.end ??= refusal
  return state
}
