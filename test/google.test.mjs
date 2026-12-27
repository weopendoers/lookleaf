import assert from 'node:assert/strict'
import test from 'node:test'
import { beginGoogle, driveAvailable, renewGoogle, returnGoogle } from '../src/drive/google.mjs'
import { onRequest } from '../functions/oauth-return.js'
import { session } from '../functions/oauth/session.js'
import { ORIGIN, SIGN_IN_SLOT } from '../src/names.mjs'

const client = '123-abc.apps.googleusercontent.com', accountId = 'sample'
const env = { GOOGLE_CLIENT_ID: client, GOOGLE_CLIENT_SECRET: 'fictional' }
const signal = new AbortController().signal
const ticket = 'v1.' + 'a'.repeat(64)
const access = change => ({ token: 'test', accountId, email: 'robin@example.invalid', expires: Date.now() + 60_000, ticket, ...change })

function tab() {
  const values = new Map()
  const win = Object.assign(new EventTarget(), {
    navigator: { onLine: true }, location: { origin: ORIGIN, hash: '', assign(url) { win.url = new URL(url) } },
    sessionStorage: { setItem: (k, v) => values.set(k, v), getItem: k => values.get(k) ?? null, removeItem: k => values.delete(k) },
    history: { replaceState(a, b, path) { assert.equal(path, '/'); win.location.hash = '' } },
  })
  return { win, values }
}
// Google sends the person back through our own return address.
async function signIn(resume = null, answer = { code: 'fictional/code+with=symbols' }) {
  const { win, values } = tab()
  await beginGoogle(client, resume, win)
  const params = win.url.searchParams, target = new URL(params.get('redirect_uri'))
  target.search = new URLSearchParams({ state: params.get('state'), ...answer })
  const result = onRequest({ request: new Request(target), env })
  assert.equal(result.status, 303)
  win.location.hash = new URL(result.headers.get('location')).hash
  return { win, values, params }
}
// Our real service with a simulated Google behind it.
const service = provider => (url, init) => session(new Request(url, { ...init, headers: { ...init.headers, Origin: ORIGIN } }), env, async (_, options) =>
  options.method === 'POST' ? provider(options.body) : Response.json({ user: { permissionId: accountId, emailAddress: 'robin@example.invalid' } }))

test('browser, return address and service agree on every value', async () => {
  const { win, values, params } = await signIn('settings')
  assert.deepEqual(['access_type', 'prompt', 'scope', 'code_challenge_method', 'include_granted_scopes'].map(key => params.get(key)),
    ['offline', 'select_account consent', 'https://www.googleapis.com/auth/drive.file', 'S256', 'false'])
  const sent = []
  const send = service(async body => {
    sent.push(body)
    return Response.json({ access_token: 'test-access', token_type: 'Bearer', scope: params.get('scope'), expires_in: 3600, refresh_token: 'mock-grant-' + sent.length })
  })
  const result = await returnGoogle(client, win, (url, init) => {
    assert.deepEqual([win.location.hash, values.size, init.credentials, init.cache, init.redirect], ['', 0, 'omit', 'no-store', 'error'])
    return send(url, init)
  })
  assert.deepEqual([result.connection.accountId, result.resume, sent[0].get('code')], [accountId, 'settings', 'fictional/code+with=symbols'])
  const proof = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent[0].get('code_verifier')))
  assert.equal(Buffer.from(proof).toString('base64url'), params.get('code_challenge'))
  assert.ok(!result.ticket.includes('mock-grant'))
  const next = await renewGoogle(client, result.ticket, accountId, signal, win, send)
  assert.deepEqual([sent[1].get('grant_type'), sent[1].get('refresh_token')], ['refresh_token', 'mock-grant-1'])
  assert.notEqual(next.ticket, result.ticket)
  assert.equal(await returnGoogle(client, win), null)
})

test('the sign-in note in this tab holds nothing private', async () => {
  const { values } = await signIn('settings')
  assert.deepEqual(Object.keys(JSON.parse(values.get(SIGN_IN_SLOT))).sort(), ['client', 'resume', 'state', 'until', 'verifier'])
})

test('a canceled, changed, old or foreign return never reaches the service', async () => {
  const never = () => assert.fail('The service was called')
  assert.match((await returnGoogle(client, (await signIn('settings', { error: 'access_denied' })).win, never)).error, /did not finish/)
  for (const change of [{ until: Date.now() - 1 }, { until: Date.now() + 9e6 }, { state: 'f'.repeat(64) }, { verifier: '0'.repeat(64) }, { client: '1-x.apps.googleusercontent.com' }]) {
    const { win, values } = await signIn()
    values.set(SIGN_IN_SLOT, JSON.stringify({ ...JSON.parse(values.get(SIGN_IN_SLOT)), ...change }))
    assert.ok((await returnGoogle(client, win, never)).error)
    assert.equal(values.size, 0)
  }
  const { win, values } = await signIn()
  values.clear()
  assert.ok((await returnGoogle(client, win, never)).error)
})

test('a refused permission, a failed service and an odd answer are explained', async () => {
  const outcome = async response => returnGoogle(client, (await signIn('settings')).win, async () => response())
  assert.match((await outcome(() => new Response(null, { status: 403 }))).error, /tick the box/)
  for (const response of [() => new Response(null, { status: 503 }), () => { throw Error() }, () => Response.json(access({ token: 'with space' })), () => Response.json(access({ expires: 1 }))]) {
    const result = await outcome(response)
    assert.match(result.error, /Could not finish/)
    assert.equal(result.resume, 'settings')
  }
  assert.equal((await outcome(() => Response.json(access({ ticket: null })))).ticket, null)
})

test('lifetime counts from this device, and a wrong clock is noticed', async () => {
  const outcome = async change => returnGoogle(client, (await signIn()).win, async () => Response.json(access(change)))
  const off = await outcome({ expires: Date.now() + 9 * 86_400_000, lifetime: 3600 })
  assert.ok(off.connection.clockIsOff && Math.abs(off.connection.expires - Date.now() - 3_600_000) < 5000)
  assert.ok(!(await outcome({ expires: Date.now() + 3_600_000, lifetime: 3600 })).connection.clockIsOff)
})

test('only a clear refusal ends saved access. Anything else is an outage', async () => {
  const { win } = tab(), renew = send => renewGoogle(client, ticket, accountId, signal, win, send)
  await assert.rejects(renew(async () => new Response(null, { status: 401, headers: { 'X-Lookleaf-Renewal': 'rejected' } })), { code: 'DRIVE_SIGN_IN' })
  for (const send of [async () => new Response(null, { status: 401 }), async () => new Response(null, { status: 503 }), async () => { throw Error() },
    async () => Response.json(access({ accountId: 'other' })), async () => Response.json(access({ ticket: 'x' }))]) {
    await assert.rejects(renew(send), { code: 'DRIVE_OFFLINE' })
  }
  await assert.rejects(renewGoogle(client, 'bad', accountId, signal, win), { code: 'DRIVE_SIGN_IN' })
})

test('a build without a Google client, or another address, offers no sign-in', async () => {
  const { win } = tab()
  assert.equal(driveAvailable('', win), false)
  assert.equal(driveAvailable(client, { location: { origin: 'http://127.0.0.1:47655' } }), false)
  assert.equal(driveAvailable(client, win), true)
  await assert.rejects(beginGoogle('', null, win), { code: 'GOOGLE' })
})
