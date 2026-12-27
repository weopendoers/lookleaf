import assert from 'node:assert/strict'
import test from 'node:test'
import { changeOutfit, createInspiration, PICTURES } from '../src/ai/pictures.mjs'

const KEY = 'sk-test-abcdefghijklmnopqrstuvwxyz'
const photo = { image: 'data:image/jpeg;base64,/9j/AAAA', width: 1152, height: 1536, ai: false }
const confirmed = { self: true, adult: true }
const jpeg = Buffer.from('ffd8ffe000044a46ffc0000b080600048001011100ffd9', 'hex')
const usage = { input_tokens: 1653, output_tokens: 1347, input_tokens_details: { text_tokens: 201, image_tokens: 1452 } }
const answer = more => ({ created: 1, data: [{ b64_json: jpeg.toString('base64') }], usage, ...more })
const never = () => new Promise(() => {})
// Node has no picture decoder. The browser test uses the real one.
const decode = async () => ({ width: 1152, height: 1536, close() {} })

// reply: an object, text, or function that acts as fetch
function provider(reply, status = 200) {
  const calls = []
  return { calls, fetch: async (url, options) => {
    calls.push({ url, ...options })
    if (typeof reply === 'function') return reply(url, options)
    return new Response(typeof reply === 'string' ? reply : JSON.stringify(reply), { status })
  } }
}
async function change(reply, { status, input, key = KEY, ...options } = {}) {
  const { calls, fetch } = provider(reply, status)
  const result = await changeOutfit({ wish: 'A navy suit', photo, confirmed, ...input }, key, { fetch, decode, ...options })
  return { ...result, code: result.problem?.code, calls }
}

test('one picture, sent once and directly to OpenAI', async () => {
  const result = await change(answer())
  assert.deepEqual([result.state, result.sent, result.problem], ['done', true, null])
  const { blob, ...picture } = result.picture
  assert.deepEqual(picture, { width: 1152, height: 1536, ai: true, kind: 'outfit' })
  assert.equal(blob.type, 'image/jpeg')
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), jpeg)
  assert.ok(Math.abs(result.usage.cost - 0.053031) < 1e-9)
  assert.equal(result.calls.length, 1)
  const [call] = result.calls
  assert.equal(call.url, PICTURES + 'edits')
  assert.deepEqual([call.method, call.credentials, call.redirect, call.cache, call.referrerPolicy], ['POST', 'omit', 'error', 'no-store', 'no-referrer'])
  assert.equal(call.headers.Authorization, 'Bearer ' + KEY)
  assert.ok(!call.body.includes(KEY))
})

test('an inspiration picture', async () => {
  const { calls, fetch } = provider(answer())
  const result = await createInspiration({ wish: 'spring picnic' }, KEY, { fetch, decode })
  assert.deepEqual([result.state, result.picture.kind, result.picture.ai, result.usage.model], ['done', 'inspiration', true, 'gpt-image-2.5-flare'])
  assert.deepEqual(calls.map(call => call.url), [PICTURES + 'generations'])
})

test('nothing is sent without the confirmation, or with anything else missing', async () => {
  for (const [expected, options] of [
    ...[undefined, null, true, {}, { self: true }, { adult: true }, { self: 'true', adult: 'true' }].map(value => ['CONFIRM', { input: { confirmed: value } }]),
    ['WISH', { input: { wish: '' } }], ['PHOTO', { input: { photo: null } }], ['ORIGINAL', { input: { photo: { ...photo, ai: true } } }],
    ['KEY', { key: 'wrong' }], ['KEY', { key: '' }],
  ]) {
    const result = await change(answer(), options)
    assert.deepEqual([result.state, result.code, result.sent, result.picture, result.usage, result.calls.length], ['failed', expected, false, null, null, 0])
  }
  const early = await change(answer(), { signal: AbortSignal.abort() })
  assert.deepEqual([early.state, early.sent, early.calls.length], ['stopped', false, 0])
})

test('stop works while waiting, also if the connection ignores it', async () => {
  const control = new AbortController()
  let seen
  const waiting = change((_, options) => { seen = options.signal; return never() }, { signal: control.signal })
  await new Promise(resolve => setTimeout(resolve, 5))
  control.abort()
  const result = await waiting
  assert.deepEqual([result.state, result.sent, result.usage, result.picture, result.problem, result.calls.length], ['stopped', true, null, null, null, 1])
  assert.ok(seen.aborted)
})

test('stop works while the picture arrives, and closes the connection', async () => {
  const control = new AbortController()
  let closed = false
  const result = await change(() => new Response(new ReadableStream({ start(stream) { stream.enqueue(new TextEncoder().encode('{"data"')); setTimeout(() => control.abort(), 5) }, cancel() { closed = true } })), { signal: control.signal })
  assert.equal(result.state, 'stopped')
  assert.ok(closed)
})

test('a late answer ends with a note that it may cost money', async () => {
  for (const reply of [never, () => new Response(new ReadableStream({}))]) {
    const result = await change(reply, { limit: 10 })
    assert.deepEqual([result.state, result.code, result.usage, result.calls.length], ['failed', 'LATE', null, 1])
    assert.match(result.problem.message, /may still charge/)
  }
})

test('a refusal by the safety check has its own state', async () => {
  const result = await change({ error: { code: 'moderation_blocked', type: 'image_generation_user_error', message: 'PROVIDER TEXT' } }, { status: 400 })
  assert.deepEqual([result.state, result.code, result.picture, result.calls.length], ['refused', 'BLOCKED', null, 1])
  assert.ok(!result.problem.message.includes('PROVIDER'))
})

test('failures are never sent again', async () => {
  for (const [expected, status, reply] of [['LIMIT', 429, { error: { code: 'rate_limit_exceeded' } }], ['CREDIT', 429, { error: { code: 'insufficient_quota' } }],
    ['KEY_REFUSED', 401, { error: {} }], ['BUSY', 503, 'not json'], ['REJECTED', 400, '']]) {
    const result = await change(reply, { status })
    assert.deepEqual([result.state, result.code, result.sent, result.calls.length], ['failed', expected, true, 1])
  }
})

test('a broken picture is not shown, but its cost is kept', async () => {
  for (const data of [undefined, [], [{}], [{ b64_json: 5 }], [{ b64_json: '%%%' }], [{ b64_json: '' }], [{ b64_json: Buffer.from('<svg onload=alert(1)>').toString('base64') }],
    [{ b64_json: jpeg.subarray(0, 12).toString('base64') }], [{ url: 'https://example.com/a.jpg' }]]) {
    const result = await change(answer({ data }))
    assert.deepEqual([result.state, result.code, result.picture, result.calls.length], ['failed', 'BROKEN', null, 1], JSON.stringify(data))
    assert.ok(result.usage.cost > 0)
  }
  for (const reply of ['', 'null', '[]', '{"data":', '<html>']) assert.deepEqual([(await change(reply)).code, (await change(reply)).usage], ['BROKEN', null])
  assert.equal((await change(answer({ usage: undefined }))).state, 'done')
})

test('a file that only looks like a picture is not shown, and Stop still counts while it is opened', async () => {
  const broken = await change(answer(), { decode: async () => { throw new Error('cannot decode') } })
  assert.deepEqual([broken.state, broken.code, broken.picture], ['failed', 'BROKEN', null])
  assert.ok(broken.usage.cost > 0)
  const control = new AbortController()
  const stopped = await change(answer(), { signal: control.signal, decode: async () => { control.abort(); return decode() } })
  assert.deepEqual([stopped.state, stopped.picture], ['stopped', null])
  assert.ok(stopped.usage.cost > 0)
})

test('an answer that is far too large is dropped', async () => {
  let pieces = 0
  const result = await change(() => new Response(new ReadableStream({ pull(stream) { pieces++; stream.enqueue(new Uint8Array(1_000_000).fill(65)) } })))
  assert.deepEqual([result.state, result.code], ['failed', 'BROKEN'])
  assert.ok(pieces < 25)
})

test('a lost connection asks once whether the key is good, and never for the picture again', async () => {
  for (const [expected, status] of [['OFFLINE', 200], ['KEY_REFUSED', 401], ['OFFLINE', null]]) {
    const result = await change(url => { if (url.startsWith(PICTURES) || !status) throw new TypeError('fetch failed'); return new Response('{}', { status }) })
    assert.deepEqual([result.state, result.code, result.calls.filter(call => call.url.startsWith(PICTURES)).length, result.calls.length], ['failed', expected, 1, 2])
    assert.equal(result.calls[1].body, undefined)
  }
  const cut = await change(() => new Response(new ReadableStream({ start(stream) { stream.error(new Error('reset')) } })))
  assert.deepEqual([cut.state, cut.code, cut.calls.length], ['failed', 'BROKEN', 1])
})
