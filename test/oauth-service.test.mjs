import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { onRequest as relay } from '../functions/oauth-return.js';
import { session, onRequest as endpoint } from '../functions/oauth/session.js';

const origin = 'https://lookleaf.weopendoers.org';
const gateway = origin + '/oauth-return';
const url = origin + '/oauth/session';
const scope = 'https://www.googleapis.com/auth/drive.file';
const client = '123-fictional.apps.googleusercontent.com';
const env = { GOOGLE_CLIENT_ID: client, GOOGLE_CLIENT_SECRET: 'fictional-secret' };
const verifier = 'ab'.repeat(32);
const state = createHash('sha256').update('lookleaf:v1:' + verifier).digest('hex');
const code = 'fictional/one+use?x=1&y=2#end';
const input = { client, code, state, verifier };
const grant = { scope, token_type: 'Bearer', access_token: 'fictional-access', expires_in: 3600 };
const user = { permissionId: 'synthetic-account', emailAddress: 'fake@example.invalid' };

function redirect(params, configuration = env, target = gateway) {
  return relay({ request: new Request(target + '?' + new URLSearchParams(params)), env: configuration });
}
function request(body = input, headers = {}, target = url) {
  return new Request(target, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers } });
}
function check(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('set-cookie'), null);
  if (status !== 303) assert.equal(response.headers.get('location'), null);
  if (status !== 200) assert.equal(response.body, null);
}

test('fixed gateway forwards only state and encoded code, including a safe cancellation probe', () => {
  const ok = redirect({ state, code, next: 'https://other.invalid', scope });
  check(ok, 303);
  assert.equal(ok.headers.get('location'), origin + '/#' + new URLSearchParams({ 'lookleaf-return': state, code }));
  for (const extra of [{}, { code, error_description: 'private' }]) {
    const cancel = redirect({ state, error: 'access_denied', ...extra });
    check(cancel, 303);
    assert.equal(cancel.headers.get('location'), origin + '/#lookleaf-return=' + state + '&code=');
  }
});

test('deployment probes distinguish routes, methods and missing production configuration', async () => {
  const get = await endpoint({ request: new Request(url), env });
  check(get, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  const post = relay({ request: request({}, {}, gateway), env });
  check(post, 405);
  assert.equal(post.headers.get('allow'), 'GET');
  for (const invalid of [{}, { ...env, GOOGLE_CLIENT_ID: 'other' }, { ...env, GOOGLE_CLIENT_SECRET: '' }]) {
    check(redirect({ state, error: 'access_denied' }, invalid), 503);
    check(await endpoint({ request: request(), env: invalid }), 503);
  }
});

test('gateway rejects foreign paths, ambiguous codes, malformed bytes and mixed state', () => {
  for (const site of [origin + '/other', gateway + '/', 'https://other.invalid/oauth-return']) {
    check(redirect({ state, code }, env, site), 400);
  }
  for (const params of [
    { state }, { code }, { state: 'a'.repeat(63), code }, { state: state.toUpperCase(), code },
    { state, code: 'x'.repeat(4097) }, { state, code: 'a\nb' },
    [['state', state], ['state', state], ['code', code]],
    [['state', state], ['code', code], ['code', code]],
  ]) check(redirect(params), 400);
});

test('session exchanges one PKCE grant and returns only short-lived access and a verified Drive identity', async () => {
  const calls = [];
  const before = Date.now();
  const response = await session(request(), env, async (target, options) => {
    calls.push({ target, options });
    if (calls.length === 1) return Response.json({ ...grant, refresh_token: 'fictional-ignore' });
    return Response.json({ user });
  });
  check(response, 200);
  assert.deepEqual(calls.map(c => c.target), ['https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)']);
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.equal(calls[0].options.method, 'POST');
  assert.deepEqual(Object.fromEntries(calls[0].options.body), {
    client_id: client, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: 'authorization_code',
    code, code_verifier: verifier, redirect_uri: gateway,
  });
  assert.deepEqual(calls[1].options.headers, { Authorization: 'Bearer ' + grant.access_token });
  assert.equal(calls[1].options.body, undefined);
  const body = await response.json();
  assert.ok(body.expires >= before + 3600000 && body.expires <= Date.now() + 3600000);
  assert.deepEqual(body, { token: grant.access_token, accountId: user.permissionId, email: user.emailAddress, expires: body.expires, lifetime: body.lifetime });
  assert.ok(body.lifetime > 3590 && body.lifetime <= 3600);
});

test('bad origin, client, verifier, binding, extra fields and oversized requests never reach Google', async () => {
  let calls = 0;
  const handle = req => session(req, env, async () => { calls++; throw Error(); });
  for (const req of [request(input, { Origin: 'null' }), request(input, { Origin: 'https://other.invalid' }),
    request(input, {}, url + '?x=1'), request(input, {}, 'https://other.invalid/oauth/session'),
    request(input, { 'Content-Type': 'text/plain' }), request(input, { 'Content-Length': '12001' })]) {
    check(await handle(req), 400);
  }
  for (const body of [null, [], '{', ' '.repeat(12001) + JSON.stringify(input), { client, ticket: 'unused' },
    ...[{ code: '' }, { client: 'different' }, { code: 'x'.repeat(4097) }, { code: 'a b' },
      { state: 'a'.repeat(64) }, { verifier: 'b'.repeat(64) }, { verifier: verifier.toUpperCase() },
      { renewable: true }, { redirect_uri: 'https://other.invalid' }].map(change => ({ ...input, ...change }))]) {
    check(await handle(request(body)), 401);
  }
  assert.equal(calls, 0);
});

test('expired or revoked grants, unexpected scopes and transport failures release no credentials or details', async () => {
  for (const [token, status] of [
    [Response.json({ error: 'invalid_grant' }, { status: 400 }), 401],
    [Response.json({ error: 'invalid_client' }, { status: 401 }), 503],
    [new Response('sensitive'), 503], [null, 503],
    ...[{ scope: undefined }, { scope: scope + ' extra' }].map(change => [Response.json({ ...grant, ...change }), 403]),
    ...[{ token_type: 'other' }, { access_token: '' }, { expires_in: 0 }, { expires_in: 86401 }]
      .map(change => [Response.json({ ...grant, ...change }), 503]),
  ]) {
    let calls = 0;
    check(await session(request(), env, async () => {
      calls++;
      if (!token) throw new DOMException('sensitive', 'TimeoutError');
      return token;
    }), status);
    assert.equal(calls, 1);
  }
  for (const [about, status] of [[new Response(null, { status: 401 }), 401],
    [new Response(null, { status: 500 }), 503], [Response.json({ user: { ...user, permissionId: '' } }), 503],
    [Response.json({ user: { ...user, emailAddress: '' } }), 503], [null, 503]]) {
    let calls = 0;
    check(await session(request(), env, async () => {
      if (++calls === 1) return Response.json(grant);
      if (!about) throw Error('sensitive');
      return about;
    }), status);
    assert.equal(calls, 2);
  }
});

const trusted = { ...input, remember: true,
  state: createHash('sha256').update('lookleaf:v1:remember:' + verifier).digest('hex') };
async function issue(refresh = 'fictional-refresh') {
  const response = await session(request(trusted), env, async (_, options) => options.body ?
    Response.json({ ...grant, refresh_token: refresh }) : Response.json({ user }));
  check(response, 200);
  const body = await response.json();
  assert.equal(body.accountId, user.permissionId);
  assert.deepEqual(Object.keys(body).sort(), ['accountId', 'email', 'expires', 'lifetime', 'ticket', 'token']);
  assert.ok(!JSON.stringify(body).includes(refresh));
  return body.ticket;
}

test('tickets are opaque, randomized, bounded and bound to this client, service and Drive account', async () => {
  const ticket = await issue();
  assert.notEqual(ticket, await issue());
  assert.ok((await issue('x'.repeat(2048))).length <= 2800);
  assert.equal(await issue('x'.repeat(2049)), null);
  const renewal = { client, ticket, accountId: user.permissionId };
  const otherClient = '456-other.apps.googleusercontent.com';
  let attempts = 0;
  for (const [body, config = env] of [
    [{ ...input, remember: true }], [{ ...input, state: trusted.state }], [{ ...input, remember: 'true' }],
    [{ ...renewal, accountId: 'different' }], [{ ...renewal, remember: true }], [{ ...renewal, code }],
    [{ ...renewal, ticket: 'v1.' + 'x'.repeat(2900) }], [{ ...renewal, ticket: ticket.slice(0, -3) + '___' }],
    [{ ...renewal, client: otherClient }, { ...env, GOOGLE_CLIENT_ID: otherClient }],
    [renewal, { ...env, GOOGLE_CLIENT_SECRET: 'rotated' }],
  ]) {
    check(await session(request(body), config, async () => { attempts++; throw Error(); }), 401);
  }
  assert.equal(attempts, 0);
});

test('renewal checks scope and account on every use and never exposes a raw or rotated credential', async () => {
  const ticket = await issue();
  const renewal = { client, ticket, accountId: user.permissionId };
  for (const [provider, about, status, rejected] of [
    [Response.json(grant), Response.json({ user }), 200, false],
    [Response.json({ ...grant, scope: 'other ' + scope }), null, 403, true],
    [Response.json({ ...grant, scope: undefined }), null, 403, false],
    [Response.json({ ...grant, refresh_token: '' }), Response.json({ user }), 503, false],
    [Response.json({ error: 'invalid_grant' }, { status: 400 }), null, 401, true],
    [Response.json({ error: 'invalid_grant' }, { status: 500 }), null, 503, false],
    [Response.json(grant), Response.json({ user: { ...user, permissionId: 'different' } }), 403, true],
    [Response.json(grant), new Response(null, { status: 403 }), 503, false],
  ]) {
    const calls = [];
    const response = await session(request(renewal), env, async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1 ? provider : about;
    });
    check(response, status);
    assert.equal(response.headers.get('X-Lookleaf-Renewal'), rejected ? 'rejected' : null);
    assert.equal(calls.length, about ? 2 : 1);
    assert.deepEqual(Object.fromEntries(calls[0].options.body), {
      client_id: client, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: 'fictional-refresh',
    });
    if (about) {
      assert.equal(calls[1].url, 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)');
      assert.deepEqual(calls[1].options.headers, { Authorization: 'Bearer ' + grant.access_token });
    }
    if (status === 200) assert.equal((await response.json()).ticket, ticket);
  }
});
