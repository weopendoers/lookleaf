// Encrypted values of this device only, such as a remembered API key. They are
// never part of sync or a backup. The vault passes its inner parts.
import { secretContext } from './contexts.mjs'
import { sealJson, unsealJson } from './crypto.mjs'
import { SECRET } from './database.mjs'

export const createSecrets = ({ key, journalId, guarded, own, writeOwn }) => ({
  async secret(name) {
    const record = await own(SECRET + name)
    return record ? guarded(() => unsealJson(key, secretContext(journalId, name), record.sealed)) : null
  },
  async setSecret(name, value) {
    const record = value === null ? null : { revision: crypto.randomUUID(), sealed: await guarded(() => sealJson(key, secretContext(journalId, name), value)) }
    await writeOwn(['state'], tx => { if (record) tx.objectStore('state').put(record, SECRET + name); else tx.objectStore('state').delete(SECRET + name) })
  },
  // Change a value that another tab may change too. change gets the current
  // value and returns the next one, or undefined to leave it alone.
  async changeSecret(name, change) {
    for (;;) {
      const before = await own(SECRET + name)
      const value = change(before ? await guarded(() => unsealJson(key, secretContext(journalId, name), before.sealed)) : null)
      if (value === undefined) return
      const record = { revision: crypto.randomUUID(), sealed: await guarded(() => sealJson(key, secretContext(journalId, name), value)) }
      let written = false
      await writeOwn(['state'], (tx, guard) => {
        const state = tx.objectStore('state'), now = state.get(SECRET + name)
        now.onsuccess = guard(() => { if (now.result?.revision === before?.revision) { state.put(record, SECRET + name); written = true } })
      })
      if (written) return value
    }
  },
})
