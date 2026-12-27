// Keep an unlocked journal open across a refresh of the same tab, and nothing
// else. The journal key is stored here only while the journal is open, wrapped
// by a random secret. That secret stays in memory until the page unloads, then
// waits in this tab for one use within seconds. Locking deletes the wrapped key.
// If another refresh cuts that use off, the pass waits again for what is left of
// its time.
//
// The page cannot tell a refresh from leaving. If this tab goes to another site,
// both halves stay in this browser profile, although no page accepts them after
// the time limit. The next page of this site deletes them, whichever it is.
import { RELOAD_DATABASE as database, RELOAD_SLOT as slot } from '../names.mjs'

const store = 'sessions'
const LIMIT = 30_000
const ABANDONED = 86_400_000, HOUR = 3_600_000
const UUID = /^[0-9a-f-]{36}$/

async function transact(mode, visit) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode)
      const request = visit(tx.objectStore(store))
      tx.oncomplete = () => resolve(request?.result)
      tx.onabort = () => reject(tx.error ?? new Error('Could not update this tab’s session.'))
    })
  } finally {
    db.close()
  }
}

// Rows left by a closed tab or a crash hold no secret. They go after a day.
function clearAbandoned(rows) {
  const request = rows.openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    if (!(cursor.value.at > Date.now() - ABANDONED)) cursor.delete()
    cursor.continue()
  }
}

const forget = id => transact('readwrite', rows => { rows.delete(id) }).catch(() => {})

// One per unlocked journal. Every failure only means that a refresh asks for the password.
export function createReload(vault) {
  const id = crypto.randomUUID(), pass = vault.reloadPass
  let saved, closed = false
  const ready = transact('readwrite', rows => {
    rows.put({ id, iv: pass.iv, wrapped: pass.wrapped, at: Date.now() })
    clearAbandoned(rows)
  }).then(() => { saved = pass }, () => {})
  // Without an automatic lock a journal can stay open for days. Show other tabs
  // that this row is still in use.
  const alive = setInterval(() => {
    void ready.then(() => transact('readwrite', rows => {
      const request = rows.get(id)
      request.onsuccess = () => { if (request.result && !closed) rows.put({ ...request.result, at: Date.now() }) }
    })).catch(() => {})
  }, HOUR)
  return {
    ready,
    // Runs while the page unloads, so it must be synchronous.
    arm(remaining) {
      if (closed || !saved || saved !== vault.reloadPass || !(remaining > 0)) return false
      try {
        sessionStorage.setItem(slot, JSON.stringify({
          id, secret: [...saved.secret], until: Date.now() + Math.min(LIMIT, remaining),
        }))
        closed = true
        return true
      } catch { return false }
    },
    drop() {
      clearInterval(alive)
      if (closed) return
      closed = true
      void ready.then(() => forget(id))
    },
  }
}

// Remove a pass that nobody will use.
export function dropReload(win = window) {
  try {
    const claim = JSON.parse(win.sessionStorage.getItem(slot))
    win.sessionStorage.removeItem(slot)
    if (UUID.test(claim?.id)) void forget(claim.id)
  } catch { /* Storage is off. */ }
}

// Read and remove the secret at once, whatever happens next. Whoever gets the
// claim calls forget() once the journal has a new pass or stays locked. Until
// then, keep() puts the secret back while the page unloads.
export function claimReload(win = window) {
  let claim
  try {
    claim = JSON.parse(win.sessionStorage.getItem(slot))
    win.sessionStorage.removeItem(slot)
  } catch { return null }
  if (!claim || !UUID.test(claim.id)) return null
  const refreshed = win.performance?.getEntriesByType?.('navigation')[0]?.type === 'reload'
  const secret = Array.isArray(claim.secret) && claim.secret.length === 32 ? new Uint8Array(claim.secret) : null
  if (refreshed && secret && claim.until > Date.now() && claim.until <= Date.now() + LIMIT) {
    let over = false
    return { id: claim.id, secret,
      keep() { if (!over) try { win.sessionStorage.setItem(slot, JSON.stringify(claim)) } catch { /* Then the password opens it. */ } },
      forget() { if (!over) { over = true; void forget(claim.id) } } }
  }
  void forget(claim.id)
  return null
}

// The wrapped key stays until forget().
export async function readReload({ id, secret }) {
  const row = await transact('readonly', rows => rows.get(id))
  return row && { secret, iv: row.iv, wrapped: row.wrapped }
}
