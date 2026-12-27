import assert from 'node:assert/strict'
import test from 'node:test'
import { UNTOUCHED, boxBetween, cover, cropTo, draw, nudge } from '../src/screens/chat/crop.mjs'

const near = (a, b) => { for (const key of Object.keys(b)) assert.ok(Math.abs(a[key] - b[key]) < 1e-9, key + ' ' + a[key] + ' ' + b[key]) }

test('a box stays inside the photo, in whatever direction it is drawn', () => {
  near(boxBetween({ x: 0.8, y: 0.9 }, { x: 0.2, y: 0.1 }), { x: 0.2, y: 0.1, width: 0.6, height: 0.8 })
  near(boxBetween({ x: -1, y: 0.5 }, { x: 2, y: 3 }), { x: 0, y: 0.5, width: 1, height: 0.5 })
  assert.equal(boxBetween({ x: 0.5, y: 0.5 }, { x: 0.501, y: 0.51 }), null, 'a tap is no box')
})

test('a thin box gets the smallest width or height, and stays inside the photo', () => {
  near(boxBetween({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.9 }), { x: 0.49, y: 0.5, width: 0.02, height: 0.4 })
  near(boxBetween({ x: 0.2, y: 1 }, { x: 0.6, y: 0.999 }), { x: 0.2, y: 0.98, width: 0.4, height: 0.02 })
  near(boxBetween({ x: 0, y: 0.1 }, { x: 0, y: 0.6 }), { x: 0, y: 0.1, width: 0.02, height: 0.5 })
})

test('a box drawn after cropping belongs to the same place of the whole photo', () => {
  const half = { x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, twice = cropTo(cropTo(UNTOUCHED, half), half)
  near(twice.crop, { x: 0.75, y: 0.75, width: 0.25, height: 0.25 })
  near(cover(cropTo(UNTOUCHED, half), half).covers[0], twice.crop)
  assert.deepEqual(UNTOUCHED.covers, [])
})

test('arrow keys never push a box out of the photo', () => {
  let box = { x: 0.9, y: 0, width: 0.1, height: 0.1 }
  near(nudge(box, 'ArrowRight', false), box)
  near(nudge(box, 'ArrowUp', false), box)
  near(nudge(box, 'ArrowRight', true), box)
  for (let i = 0; i < 100; i++) box = nudge(box, 'ArrowLeft', true)
  assert.ok(box.width > 0)
})

test('a cover lies over its place in the cropped picture', () => {
  const calls = [], canvas = { getContext: () => ({ drawImage: (...input) => calls.push(input.slice(1)), fillRect: (...input) => calls.push(input) }) }
  draw(canvas, { width: 1000, height: 2000 }, { crop: { x: 0.5, y: 0, width: 0.5, height: 1 }, covers: [{ x: 0.5, y: 0.5, width: 0.25, height: 0.25 }] })
  assert.deepEqual([canvas.width, canvas.height], [500, 2000])
  assert.deepEqual(calls, [[500, 0, 500, 2000, 0, 0, 500, 2000], [-1, 999, 252, 502]])
})
