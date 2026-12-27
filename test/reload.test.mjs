import assert from 'node:assert/strict'
import test from 'node:test'
import { claimReload } from '../src/app/reload.mjs'

const id = '10000000-0000-4000-8000-000000000001'
function tab(type, change = {}) {
  const rows = new Map([['lookleaf-reload', JSON.stringify({
    id, secret: Array(32).fill(7), until: Date.now() + 20_000, ...change,
  })]])
  return {
    rows, performance: { getEntriesByType: () => [{ type }] },
    sessionStorage: { getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value), removeItem: key => rows.delete(key) },
  }
}

test('only a refresh within seconds can claim the session, and only once', () => {
  const refreshed = tab('reload')
  assert.equal(claimReload(refreshed).id, id)
  assert.equal(refreshed.rows.size, 0)
  assert.equal(claimReload(refreshed), null)
  for (const [type, change] of [
    ['navigate'], ['back_forward'], ['reload', { until: Date.now() - 1 }], ['reload', { until: Date.now() + 90_000 }],
    ['reload', { secret: [1, 2] }], ['reload', { id: 'x' }],
  ]) {
    const win = tab(type, change)
    assert.equal(claimReload(win), null, type + JSON.stringify(change))
    assert.equal(win.rows.size, 0)
  }
})

test('a refresh that is cut off gives the pass back with its old time, until it is forgotten', () => {
  const win = tab('reload'), before = win.rows.get('lookleaf-reload'), claim = claimReload(win)
  claim.keep()
  assert.equal(win.rows.get('lookleaf-reload'), before)
  const again = claimReload(win)
  assert.deepEqual([again.id, again.secret], [claim.id, claim.secret])
  again.forget()
  again.keep()
  assert.equal(win.rows.size, 0)
})
