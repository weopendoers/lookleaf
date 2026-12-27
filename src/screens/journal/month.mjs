// The days of a month, on the calendar and not on a clock. A day is the text
// “2026-05-01”, a month “2026-05”. Nothing here depends on the time zone or on
// summer time. Only today() in edit.mjs asks the clock of the device.
import { MONTHS } from './find.mjs'

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const monthOf = date => date.slice(0, 7)
const two = number => String(number).padStart(2, '0')
const parts = text => text.split('-').map(Number)
const isLeap = year => year % 4 === 0 && year % 100 !== 0 || year % 400 === 0

export function daysIn(month) {
  const [year, number] = parts(month)
  return number === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(number) ? 30 : 31
}
export function addMonths(month, count) {
  const [year, number] = parts(month), at = year * 12 + number - 1 + count
  return String(Math.floor(at / 12)).padStart(4, '0') + '-' + two(at % 12 + 1)
}
// The same day in another month, or its last day: January 31 becomes February 28.
export function sameDay(date, count) {
  const month = addMonths(monthOf(date), count)
  return month + '-' + two(Math.min(parts(date)[2], daysIn(month)))
}
export function addDays(date, count) {
  let month = monthOf(date), day = parts(date)[2] + count
  while (day < 1) { month = addMonths(month, -1); day += daysIn(month) }
  while (day > daysIn(month)) { day -= daysIn(month); month = addMonths(month, 1) }
  return month + '-' + two(day)
}
// 0 is Sunday.
export const weekday = date => new Date(date + 'T00:00:00Z').getUTCDay()

// The first day of a week where the person lives, from the region of the
// browser's language. Monday if the browser does not know.
export function firstWeekday(language) {
  try {
    const locale = new Intl.Locale(language), info = locale.getWeekInfo?.() ?? locale.weekInfo
    return info ? info.firstDay % 7 : 1
  } catch { return 1 }
}
export const weekOrder = first => Array.from({ length: 7 }, (_, i) => (first + i) % 7)

// Weeks of seven days, with null for days of another month.
export function weeksOf(month, first) {
  const before = (weekday(month + '-01') - first + 7) % 7, days = Array(before).fill(null)
  for (let day = 1; day <= daysIn(month); day++) days.push(month + '-' + two(day))
  while (days.length % 7) days.push(null)
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7))
}
export function fullDate(date) {
  const [year, month, day] = parts(date)
  return DAY_NAMES[weekday(date)] + ', ' + MONTHS[month - 1] + ' ' + day + ', ' + year
}
// The one that stands for a day with several looks: a favorite, else the newest.
export const coverOf = looks => looks.find(look => look.liked) ?? looks[0]
