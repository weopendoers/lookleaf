import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freeTop } from '../src/app/toast.mjs'

const box = (left, top, right, bottom) => ({ left, top, right, bottom }), message = { width: 200, height: 40 }
const top = (taken, foot = 600) => freeTop(message, { left: 95, foot, taken })

test('a message lies above what stands at the bottom', () => {
  assert.equal(top([box(0, 0, 390, 60), box(0, 600, 390, 664)]), 552)
})
test('it moves up to the next gap, and what lies beside it does not matter', () => {
  const found = top([box(0, 0, 390, 60), box(20, 300, 370, 560), box(20, 200, 90, 290)])
  assert.ok(found + message.height <= 300 && found > 250)
})
test('without a gap it covers a photo, never the foot', () => {
  assert.equal(top([box(0, 0, 390, 60), box(0, 60, 390, 590)], 560), 512)
})
