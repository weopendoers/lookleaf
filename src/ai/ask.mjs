// Sends one request and reads the streamed reply. It never sends twice.
import { splitMemory, visibleText } from './memory.mjs'
import { readUsage } from './models.mjs'
import { Problem, problem, providerProblem } from './problems.mjs'
import { KEY } from './request.mjs'

export const ENDPOINT = 'https://api.openai.com/v1/responses'
export const KEY_CHECK = 'https://api.openai.com/v1/models'
const SILENCE = 120_000 // ms without a sign of life
const CHECK_TIME = 15_000 // ms for checking a key
const MAX_REPLY = 60_000 // characters
const MAX_LINE = 2_000_000
const STOPPED = Symbol('stopped')
const isCommentary = item => item?.phase === 'commentary'

const options = key => ({ credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer ' + key } })

// Free, and sends nothing but the key. Returns null if OpenAI knows the key, or
// a problem. Settings can use it when a key is typed in.
export async function checkKey(key, { signal, fetch = globalThis.fetch, limit = CHECK_TIME } = {}) {
  if (typeof key !== 'string' || !KEY.test(key)) return problem('KEY')
  const time = AbortSignal.timeout(limit), either = signal ? AbortSignal.any([signal, time]) : time
  let response
  try {
    either.throwIfAborted()
    response = await Promise.race([fetch(KEY_CHECK, { ...options(key), signal: either }),
      new Promise((_, reject) => either.addEventListener('abort', () => reject(either.reason), { once: true }))])
  } catch {
    signal?.throwIfAborted()
    return problem(time.aborted ? 'LATE' : 'OFFLINE', { free: true })
  }
  response.body?.cancel().catch(() => {})
  if (response.status === 401) return problem('KEY_REFUSED')
  // A key can be limited to asking questions, without the right to list models.
  return response.ok || response.status === 403 ? null : providerProblem(response.status, null, { free: true })
}

// Server-sent events: "data:" lines, ended by an empty line.
async function* readEvents(reader, wait) {
  const decoder = new TextDecoder()
  let buffer = '', data = []
  for (;;) {
    let chunk
    try { chunk = await wait(reader.read()) }
    catch (error) { throw error instanceof Problem || error === STOPPED ? error : problem('BROKEN') }
    buffer += decoder.decode(chunk.value, { stream: !chunk.done })
    if (buffer.length > MAX_LINE) throw problem('BROKEN')
    const lines = buffer.split('\n')
    buffer = chunk.done ? '' : lines.pop()
    if (chunk.done) lines.push('')
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '')
      if (line.startsWith('data:')) data.push(line.slice(5))
      else if (!line && data.length) {
        const source = data.join('\n').trim()
        data = []
        if (source === '[DONE]') continue
        let event
        try { event = JSON.parse(source) } catch { throw problem('BROKEN') }
        if (event && typeof event === 'object') yield event
      }
    }
    if (chunk.done) return
  }
}

// The finished reply is the authority. What streamed before was provisional.
function finalParts(response) {
  return (Array.isArray(response?.output) ? response.output : [])
    .filter(item => item?.type === 'message' && !isCommentary(item) && Array.isArray(item.content))
    .flatMap(item => item.content)
}

// Always resolves to
//   state    done | cut (too long) | refused | stopped | failed
//   text     the reply so far, without a memory suggestion
//   unfinished  true if text is only a part of the reply. Keep it, marked
//   memory   one suggestion for the person to accept, or null. Only when done
//   usage    {model, input, cached, written, output, cost}, or null if unknown
//   problem  what to tell the person, for failed
//   sent     false if nothing left this device
// onText(text) gets the whole text so far, each time it grows. After the
// signal aborts it is not called again.
export async function askOpenAI(request, key, { signal, onText = () => {}, fetch = globalThis.fetch, silence = SILENCE } = {}) {
  let raw = '', shown = '', usage = null, sent = false, refused = false
  const end = (state, more) => {
    const text = visibleText(raw).trim()
    return { state, text, unfinished: !!text && ['cut', 'stopped', 'failed'].includes(state), memory: null, usage, sent, ...more }
  }
  if (typeof key !== 'string' || !KEY.test(key)) return end('failed', { problem: problem('KEY') })
  if (signal?.aborted) return end('stopped')

  const link = new AbortController()
  const stop = () => link.abort(STOPPED)
  let timer
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => link.abort(problem('LATE')), silence) }
  const cutOff = new Promise((_, reject) => link.signal.addEventListener('abort', () => reject(link.signal.reason), { once: true }))
  cutOff.catch(() => {})
  const wait = async promise => { const value = await Promise.race([promise, cutOff]); alive(); return value }
  signal?.addEventListener('abort', stop, { once: true })
  function show(text) {
    if (text.length > MAX_REPLY) throw problem('BROKEN')
    raw = text
    const visible = visibleText(raw)
    if (visible === shown || link.signal.aborted) return
    shown = visible
    onText(visible)
  }

  let reader
  try {
    alive()
    sent = true
    let response
    try {
      const { headers, ...rest } = options(key)
      response = await wait(fetch(ENDPOINT, { ...rest, method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: request.body, signal: link.signal }))
    } catch {
      if (link.signal.aborted) throw link.signal.reason
      // On 2026-12-26 OpenAI's refusal of a key could not be read by a browser
      // here (no CORS header), so it looks like a lost connection. The free
      // check tells them apart. The question itself is not sent again.
      const reason = await wait(checkKey(key, { signal: link.signal, fetch }).catch(() => null))
      throw reason?.code === 'KEY_REFUSED' ? reason : problem('OFFLINE')
    }
    if (!response.ok) throw providerProblem(response.status, (await wait(response.json().catch(() => null)))?.error)
    if (!response.body) throw problem('BROKEN')
    reader = response.body.getReader()

    const hidden = new Set()
    for await (const event of readEvents(reader, wait)) {
      if (link.signal.aborted) throw link.signal.reason
      const { type, response: reply } = event
      if (type === 'response.output_item.added') { if (isCommentary(event.item)) hidden.add(event.item.id) }
      else if (type === 'response.output_text.delta' || type === 'response.refusal.delta') {
        if (typeof event.delta !== 'string' || hidden.has(event.item_id)) continue
        if (type === 'response.refusal.delta') refused = true
        show(raw + event.delta)
      } else if (type === 'error') throw providerProblem(0, event.error ?? event)
      else if (['response.completed', 'response.incomplete', 'response.failed'].includes(type)) {
        usage = readUsage(reply?.usage)
        if (type === 'response.failed') throw providerProblem(0, reply?.error)
        const cut = type === 'response.incomplete', reason = reply?.incomplete_details?.reason
        if (cut && reason === 'content_filter') { raw = ''; throw problem('BLOCKED') }
        if (cut && reason !== 'max_output_tokens') throw problem('BROKEN')
        const parts = finalParts(reply)
        refused ||= parts.some(part => part?.type === 'refusal')
        const text = parts.map(part => part?.type === 'output_text' ? part.text : part?.type === 'refusal' ? part.refusal : '')
          .filter(part => typeof part === 'string' && part).join('\n\n')
        if (text) show(text)
        const whole = splitMemory(raw, { remember: request.remember && !cut && !refused, known: request.known, said: request.said })
        if (!whole.text) throw problem('EMPTY')
        return end(refused ? 'refused' : cut ? 'cut' : 'done', whole)
      }
    }
    throw problem('BROKEN')
  } catch (error) {
    if (error === STOPPED) return end('stopped')
    if (error instanceof Problem) return end('failed', { problem: error })
    throw error // a mistake in this app
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    link.abort(STOPPED) // ends the connection in every case
    reader?.cancel().catch(() => {})
  }
}
