// A pretend OpenAI inside the page, and steps that the chat tests share. No
// request leaves the machine, and the key is fictional.
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { createJournal, tab, unlock } from './helpers.mjs'

export const KEY = 'sk-fictional-key-for-tests-0000000000'
export const USAGE = { input_tokens: 1500, output_tokens: 100 }
// Generated for the AI evaluation. They show nobody real.
export const person = name => ({ name: name + '.jpg', mimeType: 'image/jpeg', buffer: readFileSync(new URL('../../scripts/ai-eval/pictures/' + name + '.jpg', import.meta.url)) })

export async function pretendOpenAI(page) {
  // Should the page ever go around the pretended fetch, nothing gets out.
  await page.context().route('https://api.openai.com/**', route => route.abort())
  await page.addInitScript(USAGE => {
    const real = globalThis.fetch, encoder = new TextEncoder()
    const ai = globalThis.ai = { requests: [], wishes: [], checks: 0, keyWorks: true, answer: null, aborted: 0, stream: null, text: '',
      event(value) { this.stream.enqueue(encoder.encode('data: ' + JSON.stringify(value) + '\n\n')) },
      say(text) { this.text += text; this.event({ type: 'response.output_text.delta', delta: text }) },
      end(type = 'response.completed', more = {}, part = { type: 'output_text', text: this.text }) {
        this.event({ type, response: { output: [{ type: 'message', content: [part] }], usage: USAGE, ...more } })
        this.stream.close()
      },
      reply(text) { this.say(text); this.end() },
      refuse(text) { this.event({ type: 'response.refusal.delta', delta: text }); this.end('response.completed', {}, { type: 'refusal', refusal: text }) },
      drop() { this.stream.error(new TypeError('network error')) } }
    globalThis.fetch = async (url, options = {}) => {
      if (!String(url).startsWith('https://api.openai.com/')) return real(url, options)
      if (String(url).includes('/images/')) {
        ai.wishes.push({ kind: String(url).split('/').at(-1), ...JSON.parse(options.body) })
        const answer = await new Promise((resolve, reject) => {
          ai.picture = resolve
          ai.dropPicture = () => reject(new TypeError('network error'))
          options.signal.addEventListener('abort', () => { ai.aborted++; reject(options.signal.reason) })
          if (ai.lost) ai.dropPicture()
          else if (ai.picks) resolve(ai.picks)
        })
        return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 })
      }
      if (String(url).endsWith('/models')) { ai.checks++; return new Response('{}', { status: ai.keyWorks ? 200 : 401 }) }
      ai.requests.push(JSON.parse(options.body))
      ai.text = ''
      if (ai.lost) throw new TypeError('Failed to fetch')
      if (ai.status) return new Response(JSON.stringify({ error: { code: ai.code } }), { status: ai.status })
      const body = new ReadableStream({ start(controller) { ai.stream = controller } })
      options.signal?.addEventListener('abort', () => { ai.aborted++; try { ai.stream.error(new DOMException('Aborted', 'AbortError')) } catch { /* Ended. */ } })
      if (ai.answer) setTimeout(() => ai.reply(ai.answer))
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
    }
  }, USAGE)
}
export const ai = (page, name, ...input) => page.evaluate(([name, input]) => globalThis.ai[name](...input), [name, input])
export const setAI = (page, values) => page.evaluate(values => { Object.assign(globalThis.ai, values) }, values)
export const requests = page => page.evaluate(() => globalThis.ai.requests.map(({ input }) => {
  const [{ content }] = input
  return { ...JSON.parse(content[0].text), images: content.filter(part => part.type === 'input_image').length }
}))

// Pictures. The answer of OpenAI with a real JPEG, for ai.picture or ai.picks.
export const pictureAnswer = (file, usage = { input_tokens: 1800, output_tokens: 1400, input_tokens_details: { text_tokens: 264, image_tokens: 1536 } }) =>
  ({ body: { data: [{ b64_json: file.buffer.toString('base64') }], usage } })
export const wishes = page => page.evaluate(() => globalThis.ai.wishes.map(({ kind, prompt, images, store }) => ({ kind, prompt, images: images?.length ?? 0, image: images?.[0].image_url, store })))
export const wished = (page, number) => expect.poll(() => page.evaluate(() => globalThis.ai.wishes.length)).toBe(number)

// Waits until OpenAI has got this many questions.
export const asked = (page, number) => expect.poll(() => page.evaluate(() => globalThis.ai.requests.length)).toBe(number)

export const box = page => page.getByRole('textbox', { name: 'Your question' })
export const send = page => page.getByRole('button', { name: 'Ask', exact: true })
export const choose = (page, ...files) => page.locator('.composer input[type=file]').setInputFiles(files)
export const reply = page => page.locator('.answered, .live .reply')

// The list of past chats, from the first screen.
export async function pastChats(page) {
  await page.getByRole('button', { name: /^Past chats/ }).click()
  await expect(page.locator('.chats button').first()).toBeVisible()
}
export async function openChat(page, name) {
  if (!await page.locator('.chats').count()) await pastChats(page)
  await page.locator('.chats button', { hasText: name }).click()
}

// A journal with a key, on the Chat screen. ask: false skips the notice.
export async function startChat(page, { ask = false, key = true, url } = {}) {
  await pretendOpenAI(page)
  await createJournal(page, url)
  await tab(page, 'Chat').click()
  await expect(box(page)).toBeVisible()
  if (!key) return
  // The first question asks for the key and shows the notice.
  await box(page).fill('First question')
  await send(page).click()
  await page.getByLabel('OpenAI key').fill(KEY)
  await page.getByRole('button', { name: 'Save key' }).click()
  if (!ask) await page.getByLabel('Don’t ask again').check()
  await setAI(page, { answer: 'First reply.' })
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(reply(page)).toHaveText(/First reply\./)
  await setAI(page, { answer: null, requests: [] })
  await tab(page, 'Chat').click()
  await expect(box(page)).toBeVisible()
}

export const settled = page => page.waitForTimeout(600) // the draft is written
// The same journal in another tab, with a provider of its own.
export async function secondTab(page, context) {
  const other = await context.newPage()
  await pretendOpenAI(other)
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Chat').click()
  await expect(box(other)).toBeVisible()
  return other
}
