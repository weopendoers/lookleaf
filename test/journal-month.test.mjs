import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { addDays, addMonths, coverOf, daysIn, firstWeekday, fullDate, sameDay, weekOrder, weeksOf } from '../src/screens/journal/month.mjs'

test('every month has its days, also in leap years', () => {
  assert.deepEqual(Array.from({ length: 12 }, (_, i) => daysIn('2026-' + String(i + 1).padStart(2, '0'))), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
  assert.deepEqual(['2028-02', '2000-02', '2100-02', '1900-02'].map(daysIn), [29, 29, 28, 28])
})
test('months and days go on at the end of a year and of a short month', () => {
  assert.deepEqual([addMonths('2026-12', 1), addMonths('2026-01', -1), addMonths('2026-05', -17), addMonths('0099-12', 1)], ['2027-01', '2025-12', '2024-12', '0100-01'])
  assert.deepEqual([sameDay('2026-01-31', 1), sameDay('2028-03-31', -1), sameDay('2026-10-31', 1)], ['2026-02-28', '2028-02-29', '2026-11-30'])
  assert.deepEqual([addDays('2026-12-31', 1), addDays('2028-02-28', 1), addDays('2026-03-01', -1), addDays('2026-01-03', -7)], ['2027-01-01', '2028-02-29', '2026-02-28', '2025-12-27'])
})
test('a month is laid out by the first day of the week', () => {
  const december = weeksOf('2026-12', 1)
  assert.deepEqual(december[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
  assert.deepEqual(december.at(-1), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null])
  assert.equal(weeksOf('2026-12', 0)[0].indexOf('2026-12-01'), 2)
  assert.equal(weeksOf('2027-02', 1).length, 4) // It fits exactly.
  assert.equal(weeksOf('2026-08', 1).length, 6)
  // Each day once and in order, whatever the week starts with.
  for (const first of [0, 1, 6]) for (let i = 0; i < 60; i++) {
    const month = addMonths('2025-01', i), days = weeksOf(month, first).flat().filter(Boolean)
    assert.equal(new Set(days).size, daysIn(month))
    assert.deepEqual(days, [...days].sort())
  }
})
test('the week starts as it does where the person lives', () => {
  assert.deepEqual(['de-DE', 'en-US', 'en-GB', 'ar-EG'].map(firstWeekday), [1, 0, 1, 6])
  assert.equal(firstWeekday('not a language'), 1)
  assert.deepEqual(weekOrder(6), [6, 0, 1, 2, 3, 4, 5])
})
test('days have their full name', () => assert.deepEqual([fullDate('2026-12-26'), fullDate('2028-02-29')], ['Saturday, December 26, 2026', 'Tuesday, February 29, 2028']))
test('a favorite stands for its day, else the newest look', () => {
  assert.equal(coverOf([{ id: 'new' }, { id: 'old', liked: true }]).id, 'old')
  assert.equal(coverOf([{ id: 'new' }, { id: 'old' }]).id, 'new')
})
// Around midnight and when the clocks change, in zones on both sides of UTC.
test('the days are the same in every time zone, also when the clocks change', () => {
  const run = `import { addDays, weeksOf, weekday } from './src/screens/journal/month.mjs'
    import { today } from './src/journal/edit.mjs'
    const seen = ['2026-03', '2026-04', '2026-09', '2026-10', '2026-11'].map(month => weeksOf(month, 1))
    let date = '2025-12-31', days = ''
    for (let i = 0; i < 400; i++) { date = addDays(date, 1); days += weekday(date) }
    const local = [[2026, 2, 29, 0, 5], [2026, 2, 29, 23, 55], [2026, 9, 25, 0, 5], [2026, 9, 25, 23, 55], [2026, 11, 31, 23, 59]].map(time => today(new Date(...time)))
    console.log(JSON.stringify([seen, date, days, local]))`
  const outputs = ['UTC', 'Europe/Berlin', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Africa/Cairo', 'America/Santiago'].map(TZ =>
    execFileSync(process.execPath, ['--input-type=module', '-e', run], { cwd: new URL('..', import.meta.url), env: { ...process.env, TZ }, encoding: 'utf8' }))
  assert.equal(new Set(outputs).size, 1)
  assert.deepEqual(JSON.parse(outputs[0])[3], ['2026-03-29', '2026-03-29', '2026-10-25', '2026-10-25', '2026-12-31'])
})
