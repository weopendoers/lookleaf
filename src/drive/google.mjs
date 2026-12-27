// Google sign-in. A small service of ours exchanges the code, because Google
// needs a secret for that. It stores nothing. See functions/oauth/session.js.
import { ORIGIN, SIGN_IN_SLOT } from '../names.mjs'
import { failure } from '../journal/model.mjs'

const CALLBACK = ORIGIN + '/oauth-return'
const LIMIT = 600_000, HOUR = 3_600_000, DAY = 86_400_000
const encoder = new TextEncoder()
const isHex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const isClient = value => typeof value === 'string' && /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(value)
const isAccount = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
const isTicket = value => typeof value === 'string' && /^v1\.[\w-]{39,2797}$/.test(value)
const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
const proof = verifier => digest('lookleaf:v1:remember:' + verifier).then(hex)
const problem = text => failure('GOOGLE', text)

export const driveAvailable = (client, win = window) => isClient(client) && win.location.origin === ORIGIN

// Leaves this page for Google. resume says where to continue afterwards. It
// never holds a password, a key or anything from the journal.
export async function beginGoogle(client, resume, win = window) {
  if (!driveAvailable(client, win)) throw problem('Google Drive is not available in this version.')
  if (win.navigator.onLine === false) throw problem('You are offline. Connect to the internet to sign in.')
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32))), state = await proof(verifier)
  const challenge = btoa(String.fromCharCode(...await digest(verifier))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  const query = new URLSearchParams({ client_id: client, redirect_uri: CALLBACK, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file', include_granted_scopes: 'false', prompt: 'select_account consent', access_type: 'offline',
    state, code_challenge: challenge, code_challenge_method: 'S256' })
  try {
    win.sessionStorage.setItem(SIGN_IN_SLOT, JSON.stringify({ client, state, verifier, resume, until: Date.now() + LIMIT }))
    win.location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + query)
  } catch {
    try { win.sessionStorage.removeItem(SIGN_IN_SLOT) } catch { /* Storage is off. */ }
    throw problem('Could not open Google. Allow this site to store data, then try again.')
  }
}

const exchange = (send, signal, body) => send(ORIGIN + '/oauth/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'origin',
  signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]), body: JSON.stringify(body) })

// Counts the lifetime from this device's own clock, which can be days off.
function readConnection({ token, expires, lifetime, email, accountId }) {
  if (Number.isSafeInteger(lifetime) && lifetime > 0 && lifetime <= 86_400) expires = Date.now() + lifetime * 1000
  if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token) || !Number.isSafeInteger(expires) || expires <= Date.now() || expires > Date.now() + DAY ||
      typeof email !== 'string' || !/^[!-~]{1,320}$/.test(email) || !isAccount(accountId)) throw problem('Google gave an unexpected answer.')
  return { token, expires, email, accountId }
}

// ticket is an encrypted grant that only our service can use. The vault keeps it.
export async function renewGoogle(client, ticket, accountId, signal, win = window, send = fetch) {
  if (!driveAvailable(client, win) || !isTicket(ticket) || !isAccount(accountId)) throw failure('DRIVE_SIGN_IN', 'Connect Google Drive again to keep syncing.')
  let response, value
  try {
    response = await exchange(send, signal, { client, ticket, accountId })
    if (response.ok) value = await response.json()
  } catch { signal.throwIfAborted() }
  signal.throwIfAborted()
  if (response && [401, 403].includes(response.status) && response.headers.get('X-Lookleaf-Renewal') === 'rejected') {
    throw failure('DRIVE_SIGN_IN', 'Connect Google Drive again to keep syncing.')
  }
  try {
    const connection = readConnection(value)
    if (connection.accountId === accountId && isTicket(value.ticket)) return { connection, ticket: value.ticket }
  } catch { /* Treated like an outage. */ }
  throw failure('DRIVE_OFFLINE', 'Could not reach Google Drive. Sync will try again when you are online.')
}

// Finishes a sign-in that this tab started. Returns null, {error, resume} or
// {connection, ticket, resume}. ticket is null if Google gave no lasting access.
export async function returnGoogle(client, win = window, send = fetch) {
  const fragment = win.location.hash
  let flow = null
  try {
    flow = JSON.parse(win.sessionStorage.getItem(SIGN_IN_SLOT))
    win.sessionStorage.removeItem(SIGN_IN_SLOT)
  } catch { /* Handled below. */ }
  if (!fragment?.startsWith('#lookleaf-return=')) return null
  win.history.replaceState(null, '', '/')
  const resume = flow?.resume ?? null, canceled = { resume, error: 'Google sign-in did not finish. You can try again.' }
  const leaving = new AbortController(), stop = () => leaving.abort()
  win.addEventListener('pagehide', stop, { once: true })
  try {
    const params = new URLSearchParams(fragment.slice(1)), code = params.get('code'), state = params.get('lookleaf-return')
    if (!isClient(client) || params.size !== 2 || !code || !/^[!-~]{1,4096}$/.test(code) || !isHex(state) || flow?.state !== state || flow.client !== client ||
        !isHex(flow.verifier) || !(flow.until > Date.now() && flow.until <= Date.now() + LIMIT) || state !== await proof(flow.verifier)) return canceled
    const response = await exchange(send, leaving.signal, { client, code, state, verifier: flow.verifier, remember: true })
    if (response.status === 401) return canceled
    if (response.status === 403) return { resume, error: 'Google did not get your permission. Try again and tick the box about Google Drive files. Lookleaf then sees only its own files.' }
    if (!response.ok) throw Error()
    const value = await response.json(), connection = readConnection(value)
    if (Number.isSafeInteger(value.lifetime) && Number.isSafeInteger(value.expires) && Math.abs(value.expires - value.lifetime * 1000 - Date.now()) > HOUR) {
      connection.clockIsOff = true
    }
    return { connection, ticket: isTicket(value.ticket) ? value.ticket : null, resume }
  } catch {
    return { resume, error: 'Could not finish Google sign-in. Check your internet connection and try again.' }
  } finally { win.removeEventListener('pagehide', stop) }
}
