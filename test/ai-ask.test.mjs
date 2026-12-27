import assert from 'node:assert/strict'
import test from 'node:test'
import { askOpenAI, checkKey, ENDPOINT, KEY_CHECK } from '../src/ai/ask.mjs'
import { buildRequest } from '../src/ai/request.mjs'

const KEY = 'sk-test-abcdefghijklmnopqrstuvwxyz'
const usage = { input_tokens: 900, output_tokens: 80, total_tokens: 980 }
const request = buildRequest({ question: 'Does this work?' })
const remembering = buildRequest({ question: 'I only wear silver', remember: true, about: { text: '', memories: ['Likes blue.'] } })
const frame = event => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n'
const delta = (text, item = 'm') => ({ type: 'response.output_text.delta', item_id: item, delta: text })
const message = (text, more) => ({ type: 'message', id: 'm', role: 'assistant', content: [{ type: 'output_text', text }], ...more })
const completed = (...output) => ({ type: 'response.completed', response: { status: 'completed', output, usage } })
const incomplete = (reason, text) => ({ type: 'response.incomplete', response: { output: [message(text)], usage, incomplete_details: { reason } } })
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

// chunks: strings, bytes or functions that run before the next chunk
function server(chunks, { status = 200, hang = false } = {}) {
  const calls = []
  const fetch = async (url, options) => {
    calls.push({ url, options })
    const encoder = new TextEncoder()
    return new Response(new ReadableStream({ async start(control) {
      for (const chunk of chunks) {
        if (typeof chunk === 'function') await chunk()
        else control.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk)
      }
      if (!hang) control.close()
    }, cancel() { calls.canceled = true } }), { status })
  }
  return { fetch, calls }
}
async function ask(chunks, { on = request, ...options } = {}) {
  const { fetch, calls } = server(chunks, options), seen = []
  const result = await askOpenAI(on, KEY, { fetch, onText: text => seen.push(text), ...options })
  return { ...result, code: result.problem?.code, seen, calls }
}

test('a reply streams, and the finished text counts', async () => {
  const result = await ask([frame({ type: 'response.created', response: {} }), ': keep-alive\n\n', frame(delta('Yes')), frame(delta(', it does')),
    frame(completed({ type: 'reasoning' }, message('Yes, it does.'))), 'data: [DONE]\n\n'])
  assert.equal(result.state, 'done')
  assert.equal(result.text, 'Yes, it does.')
  assert.deepEqual(result.seen, ['Yes', 'Yes, it does', 'Yes, it does.'])
  assert.deepEqual([result.usage.input, result.usage.output, result.usage.model], [900, 80, 'gpt-6.1-terra'])
  assert.equal(result.calls.length, 1)
  const { url, options } = result.calls[0]
  assert.equal(url, ENDPOINT)
  assert.equal(options.body, request.body)
  assert.deepEqual([options.method, options.credentials, options.redirect, options.cache, options.referrerPolicy], ['POST', 'omit', 'error', 'no-store', 'no-referrer'])
})

test('a stream may be split anywhere, also inside a character', async () => {
  const bytes = new TextEncoder().encode((frame(delta('可以，')) + frame(delta('很合适 👗'))).replaceAll('\n', '\r\n') + frame(completed(message('可以，很合适 👗'))))
  const result = await ask([...bytes].map(byte => Uint8Array.of(byte)))
  assert.deepEqual([result.state, result.text, result.seen.at(-1)], ['done', '可以，很合适 👗', '可以，很合适 👗'])
})

test('commentary stays hidden', async () => {
  const result = await ask([frame({ type: 'response.output_item.added', item: { id: 'c', phase: 'commentary' } }), frame(delta('Thinking', 'c')),
    frame(delta('Yes')), frame(completed(message('Thinking', { id: 'c', phase: 'commentary' }), message('Yes')))])
  assert.deepEqual([result.text, result.seen], ['Yes', ['Yes']])
})

test('the reply works without waiting for the connection to close', async () => {
  const result = await ask([frame(completed(message('Yes')))], { hang: true, silence: 500 })
  assert.equal(result.state, 'done')
  assert.equal(result.calls.canceled, true)
})

test('a memory suggestion is separate, never visible, and only with memory on', async () => {
  const text = 'Nice.\n<remember>Only wears silver jewelry.</remember>'
  const chunks = [...text].map(letter => frame(delta(letter))).concat(frame(completed(message(text))))
  const on = await ask(chunks, { on: remembering }), off = await ask(chunks)
  assert.deepEqual([on.text, on.memory, off.text, off.memory], ['Nice.', 'Only wears silver jewelry.', 'Nice.', null])
  for (const seen of [...on.seen, ...off.seen]) assert.ok(!seen.includes('<'), seen)
  const known = await ask([frame(completed(message('OK\n<remember>likes  Blue</remember>')))], { on: remembering })
  assert.equal(known.memory, null)
})

test('a question about something sensitive leads to no suggestion', async () => {
  for (const question of ['I am six months pregnant and always need loose waistbands now', '我怀孕了，总是需要宽松的裤腰', 'I am too fat for belts, I never wear them']) {
    const on = buildRequest({ question, remember: true })
    const result = await ask([frame(completed(message('OK\n<remember>Needs loose clothes</remember>')))], { on })
    assert.deepEqual([result.text, result.memory], ['OK', null], question)
  }
})

test('the same if it was said earlier in the conversation, even in a message that no longer goes along', async () => {
  const chat = (first, more = 0) => [{ role: 'user', text: first }, { role: 'assistant', text: 'Yes.' }, ...Array.from({ length: more }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'More' }))]
  const suggest = async earlier => (await ask([frame(completed(message('OK\n<remember>Always needs loose waistbands</remember>')))],
    { on: buildRequest({ question: 'I always need loose waistbands now. And this one?', remember: true, earlier }) })).memory
  assert.equal(await suggest(chat('I am six months pregnant. Does this work?')), null)
  assert.equal(await suggest(chat('I am six months pregnant. Does this work?', 40)), null)
  assert.equal(await suggest(chat('Does this double-breasted jacket work?')), 'Always needs loose waistbands')
})

test('a reply that is too long keeps its text', async () => {
  const result = await ask([frame(delta('One')), frame(incomplete('max_output_tokens', 'One two <remember>Likes'))], { on: remembering })
  assert.deepEqual([result.state, result.text, result.memory, result.usage.output], ['cut', 'One two', null, 80])
})

test('refusals', async () => {
  const text = 'I can’t help with that.', refusal = { type: 'refusal', refusal: text }
  const whole = await ask([frame({ type: 'response.refusal.delta', delta: text }), frame(completed(message('', { content: [refusal] })))], { on: remembering })
  assert.deepEqual([whole.state, whole.text, whole.memory, whole.usage.input], ['refused', text, null, 900])
  const blocked = await ask([frame(delta('Something')), frame(incomplete('content_filter', 'Something'))])
  assert.deepEqual([blocked.state, blocked.code, blocked.text], ['failed', 'BLOCKED', ''])
})

test('broken replies keep what arrived and send nothing again', async () => {
  for (const [name, expected, chunks] of [
    ['ends early', 'BROKEN', [frame(delta('Half'))]],
    ['no JSON', 'BROKEN', [frame(delta('Half')), 'data: {oops\n\n']],
    ['connection lost', 'BROKEN', [frame(delta('Half')), () => { throw Error('secret detail') }]],
    ['server error', 'BUSY', [frame(delta('Half')), frame({ type: 'response.failed', response: { error: { code: 'server_error', message: 'secret detail' }, usage } })]],
    ['error event', 'LIMIT', [frame(delta('Half')), frame({ type: 'error', code: 'rate_limit_exceeded', message: 'secret detail' })]],
    ['unknown reason', 'BROKEN', [frame(incomplete('steered', 'Half'))]],
  ]) {
    // An erroring start() rejects the stream, as a lost connection does.
    const result = await ask(chunks)
    assert.deepEqual([result.state, result.code, result.calls.length], ['failed', expected, 1], name)
    if (name === 'connection lost') assert.ok(['', 'Half'].includes(result.text))
    else if (name !== 'unknown reason') assert.equal(result.text, 'Half', name)
    assert.ok(!result.problem.message.includes('secret'), name)
  }
  assert.equal((await ask([frame(completed())])).code, 'EMPTY')
  assert.equal((await ask([frame(completed(message('<remember>Likes red</remember>')))])).code, 'EMPTY')
  assert.equal((await ask([])).code, 'BROKEN')
})

test('what arrived before the connection broke can be kept, marked as unfinished', async () => {
  const half = await ask([frame(delta('Wear the loafers')), frame(delta(' and <rem'))])
  assert.deepEqual([half.state, half.code, half.text, half.unfinished], ['failed', 'BROKEN', 'Wear the loafers and', true])
  assert.match(half.problem.message, /may still charge/)
  for (const [chunks, expected] of [[[frame(completed(message('Yes')))], ['done', false]], [[], ['failed', false]], [[frame(incomplete('max_output_tokens', 'One'))], ['cut', true]],
    [[frame(delta('Bad')), frame(incomplete('content_filter', 'Bad'))], ['failed', false]]]) {
    const { state, unfinished } = await ask(chunks)
    assert.deepEqual([state, unfinished], expected)
  }
})

test('a failed reply still reports its usage', async () => {
  const failed = await ask([frame(delta('Half')), frame({ type: 'response.failed', response: { error: { code: 'server_error' }, usage } })])
  assert.deepEqual([failed.usage.input, failed.usage.output], [900, 80])
  assert.equal((await ask([frame(incomplete('content_filter', 'x'))])).usage.output, 80)
})

test('an endless reply is ended', async () => {
  const piece = frame(delta('a'.repeat(10_000)))
  const long = await ask(Array(7).fill(piece), { hang: true, silence: 500 })
  assert.deepEqual([long.state, long.code, long.text.length, long.calls.canceled], ['failed', 'BROKEN', 60_000, true])
})

test('silence ends the request, slow progress does not', async () => {
  const late = await ask([frame(delta('Half'))], { hang: true, silence: 40 })
  assert.deepEqual([late.state, late.code, late.text], ['failed', 'LATE', 'Half'])
  const never = await askOpenAI(request, KEY, { fetch: () => new Promise(() => {}), silence: 20 })
  assert.equal(never.problem.code, 'LATE')
  const slow = await ask([...'abcd'].flatMap(letter => [() => pause(60), frame(delta(letter))]).concat(frame(completed(message('abcd')))), { silence: 150 })
  assert.equal(slow.state, 'done')
})

test('stopping keeps the text, and nothing arrives afterwards', async () => {
  const control = new AbortController(), seen = []
  const { fetch, calls } = server([frame(delta('One')) + frame(delta(' two')), frame(completed(message('One two three')))])
  const result = await askOpenAI(request, KEY, { fetch, signal: control.signal, onText: text => { seen.push(text); control.abort() } })
  assert.deepEqual([result.state, result.text, result.unfinished, result.sent, result.usage, seen, calls.length], ['stopped', 'One', true, true, null, ['One'], 1])
  await pause(20)
  assert.deepEqual(seen, ['One'])
  const early = await askOpenAI(request, KEY, { fetch, signal: control.signal })
  assert.deepEqual([early.state, early.sent, calls.length], ['stopped', false, 1])
  const waiting = new AbortController()
  setTimeout(() => waiting.abort(), 10)
  assert.equal((await askOpenAI(request, KEY, { fetch: () => new Promise(() => {}), signal: waiting.signal })).state, 'stopped')
})

test('refused requests are explained', async () => {
  for (const [status, error, expected] of [
    [401, { code: 'invalid_api_key' }, 'KEY_REFUSED'], [403, {}, 'ACCESS'], [404, { code: 'model_not_found' }, 'MODEL'],
    [429, { code: 'credit_balance_exhausted', type: 'insufficient_quota' }, 'CREDIT'], [429, { code: 'project_spend_limit_exceeded' }, 'CREDIT'],
    [429, { code: 'rate_limit_exceeded' }, 'LIMIT'], [429, undefined, 'LIMIT'], [400, { code: 'invalid_image' }, 'REJECTED'],
    [400, { code: 'image_content_policy_violation' }, 'BLOCKED'], [503, { type: 'service_unavailable_error', code: 'server_is_overloaded' }, 'BUSY'], [500, null, 'BUSY'],
  ]) {
    const result = await ask([JSON.stringify({ error: error && { message: 'sk-secret detail', ...error } })], { status })
    assert.deepEqual([result.state, result.code, result.calls.length], ['failed', expected, 1])
    assert.ok(!result.problem.message.includes('secret'))
  }
  assert.equal((await ask(['<html>'], { status: 502 })).code, 'BUSY')
})

test('a wrong key looks like a lost connection in a browser, and is still explained', async () => {
  for (const [status, expected] of [[401, 'KEY_REFUSED'], [200, 'OFFLINE'], [0, 'OFFLINE']]) {
    const calls = []
    const result = await askOpenAI(request, KEY, { fetch: async (url, options) => {
      calls.push([url, options.body])
      if (url === ENDPOINT || !status) throw TypeError('Failed to fetch')
      return new Response('{}', { status })
    } })
    assert.equal(result.problem.code, expected)
    assert.deepEqual(calls, [[ENDPOINT, request.body], [KEY_CHECK, undefined]])
  }
})

test('checking a key', async () => {
  const answer = status => ({ fetch: async () => new Response('{}', { status }) })
  assert.equal((await checkKey('hello')).code, 'KEY')
  assert.equal(await checkKey(KEY, answer(200)), null)
  assert.equal(await checkKey(KEY, answer(403)), null)
  assert.equal((await checkKey(KEY, answer(401))).code, 'KEY_REFUSED')
  assert.equal((await checkKey(KEY, answer(500))).code, 'BUSY')
  // It never waits forever, and does not talk about charges: it is free.
  const late = await checkKey(KEY, { fetch: () => new Promise(() => {}), limit: 20 })
  const offline = await checkKey(KEY, { fetch: async () => { throw TypeError('Failed to fetch') } })
  assert.deepEqual([late.code, offline.code], ['LATE', 'OFFLINE'])
  for (const { message } of [late, offline, await checkKey(KEY, answer(500))]) assert.ok(!message.includes('charge'), message)
  const control = new AbortController()
  setTimeout(() => control.abort(), 10)
  await assert.rejects(checkKey(KEY, { fetch: () => new Promise(() => {}), signal: control.signal }), { name: 'AbortError' })
  const { fetch, calls } = server([])
  const result = await askOpenAI(request, 'not a key', { fetch })
  assert.deepEqual([result.problem.code, result.sent, calls.length], ['KEY', false, 0])
})

test('a mistake in the screen is not blamed on OpenAI', async () => {
  const { fetch } = server([frame(delta('One'))])
  await assert.rejects(askOpenAI(request, KEY, { fetch, onText() { throw TypeError('bug') } }), /bug/)
  // Browser errors have a code of their own.
  await assert.rejects(askOpenAI(request, KEY, { fetch, onText() { throw new DOMException('bug', 'HierarchyRequestError') } }), /bug/)
})
