import assert from 'node:assert/strict'
import test from 'node:test'
import { runs, spread, steps, summary, ticks } from '../src/screens/trends/chart.mjs'
import { rangesFor, since } from '../src/screens/trends/range.mjs'
import { latestText, meaningText } from '../src/screens/trends/words.mjs'

const day = date => Date.parse(date + 'T00:00:00Z') / 86_400_000
const texts = (from, to, most) => ticks(day(from), day(to), most).map(item => item.text)

test('the axis names days for a short time and months with a year for a long one', () => {
  assert.deepEqual(texts('2026-05-01', '2026-05-01', 5), ['May 1, 2026'])
  assert.deepEqual(texts('2026-05-01', '2026-06-12', 5), ['May 1', 'Jun 12'])
  assert.deepEqual(texts('2026-01-04', '2026-10-28', 4), ['2026', 'Apr', 'Jul', 'Oct'])
  assert.deepEqual(texts('2026-02-20', '2026-06-28', 4), ['Mar 2026', 'Apr', 'May', 'Jun'])
  for (const to of ['2027-01-01', '2029-06-01', '2046-01-01']) {
    const found = ticks(day('2025-11-20'), day(to), 5)
    assert.ok(found.length >= 2 && found.length <= 7, to + ' ' + found.length)
    assert.ok(found.some(({ text }) => /\d{4}/.test(text)), to)
  }
})

test('points that would cover each other move apart, but stay near their value', () => {
  assert.deepEqual(spread([10, 50, 90]), [0, 0, 0])
  assert.deepEqual(spread([10, 10]), [-4.5, 4.5])
  const many = spread(Array(12).fill(10))
  assert.equal(new Set(many).size, 12)
  assert.ok(many.every(offset => Math.abs(offset) < 20 - 4))
})

const month = (name, ...values) => values.map((value, i) => ({ date: name + '-' + String(i + 10), rating: { value, by: 'ai', outdated: false } }))
test('the summary is one short sentence, or nothing', () => {
  const many = value => Array(5).fill(value)
  assert.equal(summary([...month('2026-01', 1, 1, 2), ...month('2026-02', 5, 5, 4), ...month('2026-03', 2, 2, 1)]), 'Monthly average: 1.3 in January 2026, 1.7 in March 2026.')
  assert.equal(summary([...month('2026-01', ...many(3)), ...month('2026-03', ...many(3))]), 'The monthly average stays at 3.0.')
  assert.equal(summary([...month('2026-01', ...many(3)), ...month('2026-02', ...many(5)), ...month('2026-03', ...many(3))]), 'Monthly average: 3.0 in January 2026, 3.0 in March 2026.')
  assert.equal(summary(month('2026-01', 2, 4, 3)), 'Too early for a trend. Keep adding looks.')
  assert.equal(summary(month('2026-01', 2)), 'Rate a look from another day to see a change.')
  // The page already says that the wording is new.
  assert.equal(summary([{ date: '2026-01-20', rating: { value: 5, by: 'ai', outdated: true } }]), '')
})

test('a rating says in the words of the person what it means', () => {
  const words = { low: 'plain', high: 'black tie' }, say = (value, ends = words, more) => meaningText({ value, ...more }, ends)
  assert.deepEqual([1, 2, 3, 4, 5].map(value => say(value)), ['plain', 'closer to plain', 'in between', 'closer to black tie', 'black tie'])
  assert.deepEqual([1, 2, 3, 4, 5].map(value => say(value, { low: '', high: 'warm' })), ['', '', '', 'closer to warm', 'warm'])
  assert.deepEqual([say(null), say(1, words, { outdated: true }), meaningText(null, words)], ['', '', ''])
})

test('the line joins neighboring months, also over New Year, and stops at a gap', () => {
  const names = found => runs(found.map(month => ({ month }))).map(run => run.map(item => item.month))
  assert.deepEqual(names(['2025-11', '2025-12', '2026-01', '2026-03', '2026-05', '2026-06']), [['2025-11', '2025-12', '2026-01'], ['2026-03'], ['2026-05', '2026-06']])
  assert.deepEqual(names([]), [])
})

test('a time range is offered only if it shows some rated looks and hides others', () => {
  const today = new Date(2026, 4, 31), names = (...dates) => rangesFor(dates.map(date => ({ date, rating: { value: 3 } })), today).map(([, text]) => text)
  assert.equal(since(3, today), '2026-02-28')
  assert.equal(since(12, today), '2025-05-31')
  assert.equal(since(3, new Date(2026, 0, 15)), '2025-10-15')
  assert.deepEqual(names('2026-05-01', '2026-04-01'), ['All time'])
  assert.deepEqual(names('2020-05-01'), ['All time'])
  assert.deepEqual(names('2026-05-01', '2025-09-01'), ['All time', 'Last 3 months'])
  assert.deepEqual(names('2026-05-01', '2025-09-01', '2024-01-01'), ['All time', 'Last 12 months', 'Last 3 months'])
  assert.deepEqual(rangesFor([{ date: '2026-05-01', rating: null }], today).length, 1)
})

test('from two days on, the line goes from look to look, oldest first', () => {
  const [a, b, c] = month('2026-01', 2, 5, 4)
  assert.deepEqual(steps([a]), [])
  assert.deepEqual(steps([a, { ...b, date: a.date }]), [])
  assert.deepEqual(steps([c, a]), [{ date: a.date, value: 2 }, { date: c.date, value: 4 }])
  assert.deepEqual(steps([c, { ...b, date: a.date }, a]).map(({ value }) => value), [3.5, 4])
  assert.deepEqual(steps([a, { ...b, rating: null }, { ...c, rating: { value: 4, outdated: true } }]), [])
})

test('the list describes the latest look on its scale', () => {
  const words = { low: 'loungewear', high: 'black tie' }, say = (value, ends = words) => latestText({ value }, ends)
  assert.deepEqual([1, 2, 3, 5].map(value => say(value)), ['Latest look: loungewear', 'Latest look: closer to loungewear', 'Latest look: between loungewear and black tie', 'Latest look: black tie'])
  assert.equal(say(4, { low: '', high: '' }), 'Latest look')
})
