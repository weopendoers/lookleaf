import assert from 'node:assert/strict'
import test from 'node:test'
import { problem } from '../src/ai/problems.mjs'
import { ratingCost, ratingRequest, readRating, RATING_OUTPUT } from '../src/ai/rate.mjs'
import { runRatings } from '../src/ai/rate-run.mjs'
import { EXAMPLES } from '../src/screens/trends/examples.mjs'

const standard = { name: 'Formality', low: 'loungewear', high: 'black tie' }
const image = 'data:image/jpeg;base64,/9j/AAAA'
const usage = { cost: 0.002 }
const rated = value => ({ state: 'done', sent: true, usage, text: JSON.stringify({ result: 'rated', rating: value }) })
const said = text => ({ state: 'done', sent: true, usage, text })
const failed = code => ({ state: 'failed', sent: true, usage: null, text: '', problem: problem(code) })

// answers: what the mock says to each item, by its name.
async function run(names, answers, { wanted = () => true, signal, onAsk, save, trusted } = {}) {
  const asked = [], saved = [], seen = []
  const state = await runRatings({
    items: names, wanted, signal, trusted, changed: ({ done }) => seen.push(done),
    prepare: async item => item === 'gone' ? null : item === 'broken' ? Promise.reject(problem('PHOTO')) : item,
    ask: async item => { asked.push(item); onAsk?.(item); return typeof answers === 'function' ? answers(item) : answers[item] },
    save: save ?? (async (item, value) => { saved.push([item, value]) }),
  })
  return { state, asked, saved, seen }
}

test('a request holds one photo, the standard and nothing else', () => {
  const body = JSON.parse(ratingRequest(standard, { image }).body)
  assert.equal(body.store, false)
  assert.equal(body.max_output_tokens, RATING_OUTPUT)
  assert.equal(body.input.length, 1)
  assert.deepEqual(body.input[0].content, [{ type: 'input_text', text: '{"standard":"Formality","1 means":"loungewear","5 means":"black tie"}' }, { type: 'input_image', image_url: image, detail: 'high' }])
  assert.equal(body.text.format.strict, true)
  assert.equal(body.tools, undefined)
  assert.equal(JSON.parse(ratingRequest({ name: 'cozy', low: '', high: '' }, { image }).body).input[0].content[0].text, '{"standard":"cozy"}')
  assert.throws(() => ratingRequest({ name: 'sk-proj-' + 'a1B2'.repeat(8), low: '', high: '' }, { image }), { code: 'SECRET' })
})

// Whether real outfits then get different numbers only scripts/ai-rate/run.mjs can show.
test('the request asks for the whole scale, and the color example does not start at bright', () => {
  const { instructions, input } = JSON.parse(ratingRequest(EXAMPLES.find(item => item.name === 'Color'), { image }).body)
  assert.match(instructions, /ordinary clothes, so use all of it\. 1: .+ 2: .+ 3: .+ 4: .+ 5: /)
  assert.equal(input[0].content[0].text, '{"standard":"Color","1 means":"only neutrals","5 means":"rich or bright colors"}')
})

test('only a reply exactly as asked for counts', () => {
  assert.deepEqual(readRating('{"result":"rated","rating":4}'), { result: 'rated', value: 4 })
  assert.deepEqual(readRating('{"rating":null,"result":"cannot_judge"}'), { result: 'cannot_judge', value: null })
  assert.deepEqual(readRating('{"result":"about_the_person","rating":null}'), { result: 'about_the_person', value: null })
  for (const text of ['', '4', 'null', '[]', '"rated"', '{"result":"rated","rating":0}', '{"result":"rated","rating":6}', '{"result":"rated","rating":3.5}', '{"result":"rated","rating":"4"}',
    '{"result":"rated","rating":null}', '{"result":"cannot_judge","rating":3}', '{"result":"rated"}', '{"result":"rated","rating":4,"note":"x"}', '{"result":"other","rating":null}', 'Sure! {"result":"rated","rating":4}']) {
    assert.equal(readRating(text), null, text)
  }
})

test('the cost grows with each photo and has an upper limit', () => {
  const photo = { width: 1080, height: 1440 }, one = ratingCost(standard, [photo]), four = ratingCost(standard, Array(4).fill(photo))
  assert.ok(one.usual > 0.001 && one.usual < 0.004, String(one.usual))
  assert.ok(one.most > one.usual && one.most < 0.01)
  assert.ok(Math.abs(four.usual - 4 * one.usual) < 1e-9)
  assert.deepEqual(ratingCost(standard, []), { usual: 0, most: 0 })
})

test('every photo is asked about once and saved with its own rating', async () => {
  const { state, asked, saved, seen } = await run(['a', 'b', 'c', 'd', 'gone', 'broken'], { a: rated(1), b: rated(5), c: said('{"result":"cannot_judge","rating":null}'), d: rated(3) })
  assert.deepEqual(asked.toSorted(), ['a', 'b', 'c', 'd'])
  assert.deepEqual(saved.toSorted(), [['a', 1], ['b', 5], ['c', null], ['d', 3]])
  assert.deepEqual({ ...state, cost: Math.round(state.cost * 1000) }, { total: 6, done: 6, rated: 4, unjudged: 1, failed: ['broken'], refused: 0, missing: 1, cost: 8, unknown: 0, end: null })
  assert.equal(seen.at(-1), 6)
})

test('a strange reply is no rating, is not asked again, and three in a row end the run', async () => {
  const one = await run(['a', 'b', 'c', 'd'], { a: said('4'), b: rated(2), c: failed('BLOCKED'), d: rated(2) })
  assert.deepEqual([one.state.end, one.state.rated, one.state.failed.toSorted(), one.asked.length], [null, 2, ['a', 'c'], 4])
  const many = Array.from({ length: 20 }, (_, i) => 'x' + i), all = await run(many, () => ({ state: 'refused', sent: true, usage, text: 'No.' }))
  assert.equal(all.state.end, 'failing')
  assert.ok(all.asked.length <= 5, String(all.asked.length))
  assert.equal(all.saved.length, 0)
})

test('a lost connection ends the run and keeps what is done', async () => {
  const many = Array.from({ length: 12 }, (_, i) => 'x' + i)
  let count = 0
  const { state, asked, saved } = await run(many, () => ++count > 3 ? failed('OFFLINE') : rated(3))
  assert.equal(state.end.code, 'OFFLINE')
  assert.equal(saved.length, 3)
  assert.ok(asked.length <= 6, String(asked.length))
  assert.ok(state.unknown >= 1)
  assert.equal(state.done, 3)
})

test('a standard about the person ends the run without a rating', async () => {
  const { state, saved, asked } = await run(['a', 'b', 'c', 'd', 'e', 'f', 'g'], () => said('{"result":"about_the_person","rating":null}'))
  assert.equal(state.end, 'person')
  assert.equal(saved.length, 0)
  assert.ok(asked.length <= 3)
  assert.equal((await run(['a'], { a: said('{"result":"overall_score","rating":null}') })).state.end, 'score')
})

test('Stop sends nothing more and keeps answers that were already complete', async () => {
  const stop = new AbortController(), many = Array.from({ length: 12 }, (_, i) => 'x' + i)
  const { state, asked, saved } = await run(many, item => item === 'x2' ? { state: 'stopped', sent: true, usage: null, text: '' } : rated(4), { signal: stop.signal, onAsk: item => { if (item === 'x2') stop.abort() } })
  assert.equal(state.end, 'stopped')
  assert.ok(asked.length <= 3)
  assert.equal(saved.length, state.rated)
  assert.equal(state.unknown, 1)
})

test('a photo that was rated elsewhere meanwhile is not sent', async () => {
  const { state, asked } = await run(['a', 'b'], { a: rated(1), b: rated(2) }, { wanted: item => item !== 'b' })
  assert.deepEqual(asked, ['a'])
  assert.deepEqual([state.rated, state.done, state.total], [1, 2, 2])
})

test('when saving fails, the run ends and says why', async () => {
  const full = Object.assign(new Error('No space left.'), { code: 'FULL' })
  const { state, asked } = await run(Array.from({ length: 9 }, (_, i) => 'x' + i), () => rated(4), { save: async () => { throw full } })
  assert.equal(state.end, full)
  assert.ok(asked.length <= 3)
  assert.equal(state.rated, 0)
})

test('one mistaken refusal is one photo without an answer, and only photos that agree end a run', async () => {
  const no = said('{"result":"about_the_person","rating":null}'), many = Array.from({ length: 30 }, (_, i) => 'x' + i)
  let count = 0
  const late = await run(many, () => ++count === 10 ? no : rated(3))
  assert.deepEqual([late.state.end, late.state.rated, late.state.failed.length, late.state.refused], [null, 29, 1, 1])
  const first = await run(['a', 'b', 'c'], { a: no, b: rated(2), c: rated(4) })
  assert.deepEqual([first.state.end, first.state.rated, first.state.failed], [null, 2, ['a']])
  // Rated by this wording before.
  assert.equal((await run(['a'], { a: no }, { trusted: true })).state.end, null)
  // A photo that cannot be judged says nothing about the standard.
  assert.equal((await run(['a', 'b', 'c'], { a: no, b: said('{"result":"cannot_judge","rating":null}'), c: no })).state.end, 'person')
})
