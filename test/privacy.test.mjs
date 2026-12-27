import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { OPENAI_KEEPS } from '../src/ai/notice.mjs'

test('the privacy page and the notices before sending say the same about OpenAI', async () => {
  const page = await readFile(new URL('../src/privacy.html', import.meta.url), 'utf8')
  assert.ok(page.includes(OPENAI_KEEPS.slice(OPENAI_KEEPS.indexOf('It may keep'))))
})

test('the privacy page says what file names show and what the sign-in returns, and may be found', async () => {
  const [page, start] = await Promise.all(['privacy', 'index'].map(name => readFile(new URL('../src/' + name + '.html', import.meta.url), 'utf8')))
  assert.match(page, /file names hold the date of the look/)
  assert.match(page, /the email address and the ID of your Google account/)
  for (const html of [page, start]) assert.doesNotMatch(html, /noindex|early test version/)
})
