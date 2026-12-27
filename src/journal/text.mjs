import { LIMITS, canonical, failure } from './model.mjs'

// Text a person typed, such as a note. Two devices can change it at the same
// time, and neither version may get lost. So text is a list of versions that do
// not know about each other. Usually there is one. seen counts the edits per
// device that a version includes, which tells a newer version from a rival one.
const covers = (a, b) => Object.entries(b.seen).every(([device, count]) => (a.seen[device] ?? 0) >= count)
// Equal texts from two devices still need one order that every device agrees on.
const orderOf = item => canonical([item.text, item.seen])
const order = (a, b) => orderOf(a) < orderOf(b) ? -1 : orderOf(a) > orderOf(b) ? 1 : 0

export function mergeText(a, b) {
  const versions = []
  for (const item of [...a, ...b]) {
    const same = versions.findIndex(other => covers(other, item) && covers(item, other))
    if (same < 0) versions.push(item)
    else if (order(versions[same], item) < 0) versions[same] = item
  }
  return versions.filter(item => !versions.some(other => other !== item && covers(other, item))).sort(order)
}

export const readText = versions => [...new Set(versions.map(item => item.text).filter(text => text.trim()))].join('\n\n')

// from is the text the person started from. If the stored text is another one
// by now, they never saw it, so it stays next to what they wrote.
export function writeText(versions, text, device, from) {
  const current = readText(versions)
  if (current === text || from === text) return versions
  if (from !== undefined && from !== current) {
    text = [...new Set([current, text].filter(part => part.trim()))].join('\n\n')
    if (text === current) return versions
    if (text.length > LIMITS.text) throw failure('TOO_LONG', 'This text was also changed somewhere else, and both together are too long. Copy your text, then open it again.')
  }
  const seen = {}
  for (const item of versions) {
    for (const [id, count] of Object.entries(item.seen)) seen[id] = Math.max(seen[id] ?? 0, count)
  }
  seen[device] = (seen[device] ?? 0) + 1
  return [{ text, seen }]
}
