// The day in a photo, and finding looks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayTaken } from '../src/photo.mjs'
import { byMonth, findLooks, monthText } from '../src/screens/journal/find.mjs'

// A camera's Exif block, in either byte order, somewhere in a file.
function exif(text, { small = false, before = 20, tag = 0x9003 } = {}) {
  const bytes = new Uint8Array(before + 100), view = new DataView(bytes.buffer, before), put = (at, value) => bytes.set(new TextEncoder().encode(value), before + at)
  put(0, 'Exif\0\0' + (small ? 'II' : 'MM'))
  const tiff = new DataView(bytes.buffer, before + 6)
  tiff.setUint16(2, 42, small); tiff.setUint32(4, 8, small)
  tiff.setUint16(8, 1, small); tiff.setUint16(10, 0x8769, small); tiff.setUint16(12, 4, small); tiff.setUint32(14, 1, small); tiff.setUint32(18, 26, small)
  tiff.setUint16(26, 1, small); tiff.setUint16(28, tag, small); tiff.setUint16(30, 2, small); tiff.setUint32(32, 20, small); tiff.setUint32(36, 44, small)
  put(6 + 44, text)
  assert.ok(view)
  return bytes
}

test('reads the day a photo was taken in both byte orders', () => {
  assert.equal(dayTaken(exif('2024:06:09 23:59:59')), '2024-06-09')
  assert.equal(dayTaken(exif('2024:06:09 00:00:01', { small: true, before: 3000 })), '2024-06-09')
  // A view into a larger buffer.
  assert.equal(dayTaken(new Uint8Array(exif('2024:06:09 10:00:00').buffer, 5)), '2024-06-09')
})

test('a day that cannot be right counts as unknown', () => {
  for (const text of ['0000:00:00 00:00:00', '2024:02:31 10:00:00', '1970:01:01 00:00:00', '2027:01:01 10:00:00', 'yesterday, at noon', '']) assert.equal(dayTaken(exif(text), '2026-12-26'), null, text)
  assert.equal(dayTaken(exif('2024:06:09 10:00:00', { tag: 0x0132 })), null, 'the date of the last change does not count')
  assert.equal(dayTaken(new Uint8Array(200)), null)
  assert.equal(dayTaken(new Uint8Array()), null)
  const whole = exif('2024:06:09 10:00:00')
  for (let length = 0; length < whole.length - 20; length += 7) assert.doesNotThrow(() => dayTaken(whole.slice(0, length)))
})

const look = (date, note = '', liked = false) => ({ date, note, liked })
const looks = [look('2026-05-11', 'Café: BLUE jeans', true), look('2026-05-01', 'Linen shirt'), look('2025-12-24', 'Velvet, 1 brooch')]
const dates = (text, liked) => findLooks(looks, { text, liked }).map(item => item.date)

test('finds looks by words in the note, whatever the case and accents', () => {
  assert.deepEqual(dates('cafe blue'), ['2026-05-11'])
  assert.deepEqual(dates('CAFÉ'), ['2026-05-11'])
  assert.deepEqual(dates('blue linen'), [])
  assert.equal(dates('  ').length, 3)
  assert.deepEqual(dates('', true), ['2026-05-11'])
  assert.deepEqual(dates('linen', true), [])
})

test('finds looks by date', () => {
  assert.deepEqual(dates('may'), ['2026-05-11', '2026-05-01'])
  assert.deepEqual(dates('May 1, 2026'), ['2026-05-01'])
  assert.deepEqual(dates('dec 2025'), ['2025-12-24'])
  assert.deepEqual(dates('friday'), ['2026-05-01'])
  for (const text of ['2026-05-01', '5/1', '5/1/2026']) assert.deepEqual(dates(text), ['2026-05-01'], text)
  assert.deepEqual(dates('2026-05'), ['2026-05-11', '2026-05-01'])
  assert.deepEqual(dates('may linen'), ['2026-05-01'])
})

test('groups by month', () => {
  assert.deepEqual(byMonth(looks).map(([month, items]) => [monthText(month), items.length]), [['May 2026', 2], ['December 2025', 1]])
})
