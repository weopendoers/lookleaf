// The open journal. Changes run one after another, and each is saved before
// anyone sees it. If another tab saved first, the change runs again on that
// version, so a change function must not depend on anything but its arguments.
import { createClock, latestStamp } from './clock.mjs'
import { mergeJournals } from './merge.mjs'
import { canonical, failure } from './model.mjs'

export function createStore(vault) {
  const listeners = new Set()
  let clock = createClock(vault.device, latestStamp(vault.journal)), tail = Promise.resolve()

  // source: 'here' for a change in this tab, 'sync' for one from Drive, 'tab' for another tab.
  function tell(source) { for (const listener of [...listeners]) listener(source) }
  async function refresh() {
    const before = vault.revision
    await vault.refresh()
    if (vault.revision === before) return
    clock.see(latestStamp(vault.journal))
    tell('tab')
  }
  function queue(work) {
    const job = tail.then(work)
    tail = job.catch(() => {})
    return job
  }
  function run(change, extras, source) {
    const only = !extras?.photos?.size && !extras?.chatPhotos?.length && !extras?.clearDraft
    return queue(async () => {
      for (let attempt = 0; ; attempt++) {
        if (!vault.journal) throw failure('CLOSED', 'The journal is locked.')
        const next = structuredClone(vault.journal)
        const result = change(next, clock)
        if (result?.then) throw new TypeError('A change must finish at once.')
        if (only && canonical(next) === canonical(vault.journal)) return result
        try {
          await vault.save(next, extras)
          tell(source)
          return result
        } catch (error) {
          if (error.code !== 'CONFLICT' || attempt > 20) throw error
          await refresh()
        }
      }
    })
  }
  return {
    get: () => vault.journal,
    get device() { return clock.device },
    // Saved together with the change, or not at all:
    // photos: Map of photo ID to JPEG Blob for looks the change adds.
    // chatPhotos: [{conversation, id, blob}] for messages the change adds.
    // clearDraft: 'look' or 'chat' when the change is that finished draft.
    update: (change, extras) => run(change, extras, 'here'),
    merge(other) {
      clock.see(latestStamp(other))
      return run(journal => { Object.assign(journal, mergeJournals(journal, other)) }, undefined, 'sync')
    },
    refresh: () => queue(refresh),
    settled: () => tail,
    // The vault was changed without the store, such as by a new password.
    changed(source) { clock.see(latestStamp(vault.journal)); tell(source) },
    subscribe(listener, signal) {
      listeners.add(listener)
      const stop = () => listeners.delete(listener)
      signal?.addEventListener('abort', stop, { once: true })
      return stop
    },
  }
}
