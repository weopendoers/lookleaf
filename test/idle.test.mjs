import assert from 'node:assert/strict'
import test from 'node:test'
import { createIdle } from '../src/app/idle.mjs'

test('after a long sleep the lock tells when the journal was last used', t => {
  const page = new EventTarget(), scope = new AbortController(), calls = []
  let time = 1000
  t.mock.method(globalThis, 'setTimeout', () => 0)
  globalThis.document = page
  globalThis.addEventListener ??= () => {}
  t.after(() => { scope.abort(); delete globalThis.document })
  createIdle({ setting: () => 2, lock: last => calls.push(last), held: () => false, signal: scope.signal, now: () => time })
  time += 10 * 3_600_000
  page.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(calls, [1000])
})
