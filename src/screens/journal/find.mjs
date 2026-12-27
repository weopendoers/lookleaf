// Which looks to show: only liked ones, or those whose note or date matches a
// search. Plain functions, so they can be tested without a browser.
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

// Small and capital letters and accents make no difference.
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// "2026-05-01" can be found as may, fri, 1, 2026, 2026-05 or 5/1.
function dateWords(date) {
  const [year, month, day] = date.split('-').map(Number)
  return { names: [MONTHS[month - 1].toLowerCase(), DAYS[new Date(date + 'T00:00:00Z').getUTCDay()]],
    numbers: [String(day), date.slice(0, 4), date, date.slice(0, 7), month + '/' + day, month + '/' + day + '/' + year] }
}
const hasDate = (date, word) => /^\d/.test(word) ? date.numbers.includes(word) : word.length > 2 && date.names.some(name => name.startsWith(word))

// Every word must be in the note or name the date.
export function findLooks(looks, { text = '', liked = false } = {}) {
  const words = plain(text).split(/[\s,]+/).filter(Boolean)
  return looks.filter(look => {
    if (liked && !look.liked) return false
    if (!words.length) return true
    const note = plain(look.note), date = dateWords(look.date)
    return words.every(word => note.includes(word) || hasDate(date, word))
  })
}

// [[“2026-05”, looks]], in the order of the looks.
export const byMonth = looks => [...Map.groupBy(looks, look => look.date.slice(0, 7))]
export const monthText = month => MONTHS[month.slice(5) - 1] + ' ' + Number(month.slice(0, 4))
