// Stamps order changes across devices. Each one is later than everything the
// device has seen, even if its own clock runs behind. Stamps sort as text.
export const STAMP = /^[0-9a-z]{9}-[0-9a-z]{3}-[0-9a-f]{8}$/
const LAST_COUNT = 36 ** 3 - 1

export const newDevice = () => Array.from(crypto.getRandomValues(new Uint8Array(4)),
  byte => byte.toString(16).padStart(2, '0')).join('')

export function createClock(device, latest = '', now = Date.now) {
  let last = latest
  return {
    device,
    see(stamp) { if (stamp > last) last = stamp },
    tick() {
      const [time, count] = last ? last.split('-').slice(0, 2).map(part => parseInt(part, 36)) : [0, 0]
      let ms = Math.max(now(), time), next = ms === time ? count + 1 : 0
      if (next > LAST_COUNT) { ms++; next = 0 }
      last = [ms.toString(36).padStart(9, '0'), next.toString(36).padStart(3, '0'), device].join('-')
      return last
    },
  }
}

export const stampTime = stamp => parseInt(stamp.slice(0, 9), 36)

// The newest stamp anywhere in a journal.
// Only fields that hold stamps count. A note can look like a stamp too.
const FIELDS = ['at', 'added', 'standard']
export function latestStamp(value) {
  let latest = ''
  const see = stamp => { if (typeof stamp === 'string' && stamp > latest && STAMP.test(stamp)) latest = stamp }
  function visit(node) {
    if (!node || typeof node !== 'object') return
    for (const [key, item] of Object.entries(node)) {
      if (FIELDS.includes(key)) for (const stamp of typeof item === 'string' ? [item] : Object.values(item ?? {})) see(stamp)
      else visit(item)
    }
  }
  visit(value)
  return latest
}
