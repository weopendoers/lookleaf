// What createDraft keeps while a screen saves. The vault is real.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { setPreference } from '../src/journal/edit.mjs'
import { createStore } from '../src/journal/store.mjs'
import { create } from '../src/vault/vault.mjs'
import { PASSWORD } from './fixtures/journal.mjs'
import { useDatabase } from './fixtures/database.mjs'

const page = new EventTarget()
globalThis.document = page
globalThis.addEventListener = page.addEventListener.bind(page)
const { createDraft } = await import('../src/draft.mjs')

let storage
beforeEach(() => { storage = useDatabase() })
// A box for messages that stays open, such as the one in Chat.
async function box(t) {
  const vault = await create(PASSWORD), store = createStore(vault), scope = new AbortController(), sent = []
  t.after(() => scope.abort())
  const screen = { text: '', type(text) { screen.text = text; draft.changed() } }
  const draft = createDraft({ vault, kind: 'chat', signal: scope.signal, read: () => screen.text ? { data: { text: screen.text } } : null })
  let turn = 0
  return { screen, draft, sent, vault,
    kept: async () => (await vault.draft('chat'))?.data.text ?? null,
    send: during => draft.finish(async () => {
      const text = screen.text
      await during?.()
      await store.update((journal, clock) => setPreference(journal, clock, 'chatLimit', 20 + ++turn), { clearDraft: 'chat' })
      sent.push(text)
      if (screen.text === text) screen.text = ''
      else screen.text = screen.text.slice(text.length)
    }) }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 400))

test('the second message is kept as well as the first', async t => {
  const { screen, draft, sent, kept, send } = await box(t)
  for (const words of ['Fictional first', 'Fictional second']) {
    screen.type(words)
    assert.equal(draft.saved, false)
    await settle()
    assert.deepEqual([await kept(), draft.saved], [words, true])
    await send()
    assert.equal(await kept(), null)
  }
  assert.deepEqual(sent, ['Fictional first', 'Fictional second'])
  await settle()
  assert.equal(await kept(), null, 'nothing that was sent comes back')
})

test('what is typed during a save is the next draft', async t => {
  const { screen, draft, sent, kept, send } = await box(t)
  screen.type('Fictional first')
  await send(async () => { screen.type('Fictional first, and more'); await settle() })
  await settle()
  assert.deepEqual([sent, await kept(), draft.saved], [['Fictional first'], ', and more', true])
})

test('a failed save keeps the words', async t => {
  const { screen, draft, kept, send } = await box(t)
  screen.type('Fictional first')
  await assert.rejects(send(() => { storage.failNextPut = true }), { code: 'FULL' })
  await settle()
  assert.deepEqual([await kept(), draft.saved], ['Fictional first', true])
})

test('after finish() alone nothing is written until resume()', async t => {
  const { screen, draft, kept } = await box(t)
  screen.type('Fictional')
  await draft.finish()
  screen.type('Fictional words')
  await settle()
  assert.equal(await kept(), null)
  draft.resume()
  await settle()
  assert.equal(await kept(), 'Fictional words')
})
