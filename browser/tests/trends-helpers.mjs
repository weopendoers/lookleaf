// A journal with looks, ready for Trends, and a mock of OpenAI. No paid calls.
import { expect } from '@playwright/test'
import { heading, PASSWORD, picture, tab, unlock } from './helpers.mjs'

export const FORMALITY = 'Formality, 1 = loungewear, 5 = black tie'
export const KEY = 'sk-fictional-' + 'a1B2'.repeat(8)

// Runs in the page before any screen uses the journal.
// looks: [{date, ai?, rating?, by?}], newest or oldest first. standard: text or null.
export async function seed(page, { looks = [], standard = FORMALITY, key = KEY, notice = false, url = '/' } = {}) {
  await page.goto(url)
  await expect(page.getByRole('button', { name: 'Start your journal' })).toBeVisible()
  await page.evaluate(async ({ PASSWORD, bytes, looks, standard, key, notice }) => {
    const [{ create }, { createStore }, edit, { preparePhoto }, { addStandard, rateByAI, rateByHand }, { saveKey }] = await Promise.all(
      ['./vault/vault.mjs', './journal/store.mjs', './journal/edit.mjs', './photo.mjs', './journal/standards.mjs', './journal/keys.mjs'].map(path => import(path)))
    const vault = await create(PASSWORD), store = createStore(vault)
    const { blob, ...photo } = await preparePhoto(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const added = looks.map(look => ({ ...look, photo: { ...photo, id: crypto.randomUUID(), ...(look.ai ? { ai: true } : {}) } }))
    await store.update((journal, clock) => {
      const id = standard && addStandard(journal, clock, standard)
      added.forEach((look, i) => {
        edit.addLook(journal, clock, { date: look.date, photos: [look.photo], created: i })
        if (look.rating === undefined) return
        if (look.by === 'person') rateByHand(journal, clock, id, look.photo.id, look.rating)
        else rateByAI(journal, clock, id, look.photo.id, { value: look.rating, model: 'mock', standard: journal.standards[id].at })
      })
      if (!notice) edit.setPreference(journal, clock, 'askBeforeSending', false)
    }, { photos: new Map(added.map(look => [look.photo.id, blob])) })
    if (key) await saveKey({ vault, store }, key, { remember: true })
    vault.close()
  }, { PASSWORD, bytes: [...picture().buffer], looks, standard, key, notice })
  await page.reload()
  await unlock(page)
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(heading(page, 'Journal')).toBeVisible()
}
export const openTrends = page => page.evaluate(() => {
  history.replaceState({ place: { name: 'trends', params: {}, index: 0 } }, '')
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
})
export async function openTrend(page, name = 'Formality') {
  await openTrends(page)
  await page.getByRole('button', { name: new RegExp('^' + name) }).click()
  await expect(heading(page, name)).toBeVisible()
}
export const days = (count, month = '2026-05') => Array.from({ length: count }, (_, i) => ({ date: month + '-' + String(i + 1).padStart(2, '0') }))

const usage = { input_tokens: 1400, output_tokens: 34 }
const stream = text => 'data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: text }) + '\n\ndata: ' + JSON.stringify({ type: 'response.completed', response: { usage,
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }] } }) + '\n\n'
export const rated = rating => JSON.stringify({ result: 'rated', rating })

// answer(number): the text of the reply, or 'lost', or an HTTP status, or a
// promise of one. Returns all requests, as the page sent them.
export async function mock(target, answer = () => rated(3)) {
  const asked = [], cors = { 'Access-Control-Allow-Origin': '*' }
  await target.route('https://api.openai.com/**', async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': '*, authorization, content-type' } })
    if (request.url().endsWith('/models')) return route.fulfill({ status: 200, headers: cors, json: {} })
    asked.push({ headers: request.headers(), body: request.postDataJSON() })
    const reply = await answer(asked.length)
    if (reply === 'lost') return route.abort('connectionfailed').catch(() => {})
    if (typeof reply === 'number') return route.fulfill({ status: reply, headers: cors, json: { error: {} } })
    await route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream' }, body: stream(reply) }).catch(() => {}) // Stopped meanwhile.
  })
  return asked
}
export function gate() {
  let open
  const promise = new Promise(done => { open = done })
  return { promise, open }
}
