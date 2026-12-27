// The person's own OpenAI key. It is in one of three places:
// lock    only in memory, until the journal locks or the page closes
// device  in this device's vault, encrypted
// sync    in the journal, so every device that syncs it has the key
//
// A copy of this device's own remembers the last synced key or removal it knew.
// When a later one arrives, the copy goes, even if it was typed in meanwhile.
// Clocks can be wrong, and a removal has to work. docs/data.md has the rules.
import { failure } from './model.mjs'

const NAME = 'openai'
const memory = new WeakMap() // open vault: {key, seen, saved}

const shared = store => {
  const journal = store.get()
  if (!journal) throw failure('CLOSED', 'The journal is locked.')
  return journal.keys[NAME]
}
const outdated = (own, common) => Boolean(common && common.at > own.seen)

// Delete copies that a later key or removal has replaced. The value is checked
// again while it is changed, because another tab may just have saved a new one.
async function tidy({ vault, store }) {
  const common = shared(store), held = memory.get(vault)
  if (held && outdated(held, common)) memory.delete(vault)
  const own = await vault.secret(NAME)
  if (own && outdated(own, common)) await vault.changeSecret(NAME, now => now && outdated(now, common) ? null : undefined)
}

// {key, place: 'lock' | 'device' | 'sync'}, or null.
export async function findKey({ vault, store }) {
  const own = await vault.secret(NAME), common = shared(store), held = memory.get(vault), found = []
  if (held && !outdated(held, common)) found.push({ ...held, place: 'lock' })
  if (own && !outdated(own, common)) found.push({ ...own, place: 'device' })
  // Another tab can have saved the one on the device later.
  const [last] = found.sort((a, b) => b.saved - a.saved)
  if (last) return { key: last.key, place: last.place }
  return common?.value ? { key: common.value, place: 'sync' } : null
}
export const readKey = async app => (await findKey(app))?.key ?? null

// remember: keep it on this device. sync: keep it on every device that syncs,
// which includes this one. Neither: use it until the journal locks. Saving
// without sync takes a synced key away from the other devices.
export async function saveKey({ vault, store }, text, { remember = false, sync = false } = {}) {
  const key = typeof text === 'string' ? text.trim() : ''
  if (!key || key.length > 1000 || /\s/.test(key)) throw failure('KEY', 'Paste the whole key, without spaces.')
  if (sync) {
    await store.update((journal, clock) => { journal.keys[NAME] = { value: key, at: clock.tick() } })
    return tidy({ vault, store })
  }
  const seen = await store.update((journal, clock) => {
    if (journal.keys[NAME]?.value) journal.keys[NAME] = { value: null, at: clock.tick() }
    return journal.keys[NAME]?.at ?? ''
  })
  // If it cannot be stored, it still works until the lock.
  const own = { key, seen, saved: Date.now() }
  memory.set(vault, own)
  await vault.setSecret(NAME, remember ? own : null)
  if (remember) memory.delete(vault)
}

// everywhere: also on devices that remember a key of their own, once they sync.
export async function forgetKey({ vault, store }, { everywhere = false } = {}) {
  if (everywhere) await store.update((journal, clock) => { journal.keys[NAME] = { value: null, at: clock.tick() } })
  memory.delete(vault)
  await vault.setSecret(NAME, null)
}

// Runs while a journal is open, so that a removal deletes the copy here even
// if nobody opens Chat or Settings.
export function watchKey({ vault, store, signal }) {
  let seen
  const check = () => {
    const at = store.get()?.keys[NAME]?.at
    if (at === seen) return
    seen = at
    tidy({ vault, store }).catch(() => { seen = undefined }) // Try again after the next change.
  }
  store.subscribe(check, signal)
  signal.addEventListener('abort', () => memory.delete(vault), { once: true })
  check()
}
