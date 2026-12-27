export const origin = 'https://lookleaf.weopendoers.org';
export const callback = origin + '/oauth-return';
const scope = 'https://www.googleapis.com/auth/drive.file';
export const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
export const fail = (status, allow) => new Response(null, {
  status, headers: allow ? { ...headers, Allow: allow } : headers,
});
export const text = (value, max = 4096) => typeof value === 'string' && value.length <= max && /^[!-~]+$/.test(value);
export const nonce = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function configured(env) {
  return text(env?.GOOGLE_CLIENT_ID) && /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(env.GOOGLE_CLIENT_ID) &&
    text(env.GOOGLE_CLIENT_SECRET);
}

// Bound streamed requests too, including bodies with no Content-Length.
const limit = 12000;
async function payload(request) {
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
    if (value.length > buffer.length - size) {
      void reader.cancel().catch(() => {});
      throw Error();
    }
    buffer.set(value, size);
    size += value.length;
  }
}

const encode = value => new TextEncoder().encode(value);
const account = value => text(value, 128) && /^[\w-]+$/.test(value);
const pack = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

// Stateless tickets are still credentials. Only the journal's encrypted local
// settings may retain one. Rotating the client secret invalidates old tickets.
async function ticketKey(env) {
  const source = await crypto.subtle.importKey('raw', encode(env.GOOGLE_CLIENT_SECRET), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt: encode(callback), info: encode('lookleaf:drive-renewal:v1'),
  }, source, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function binding(iv, client, accountId) {
  return { name: 'AES-GCM', iv, additionalData: encode(JSON.stringify([client, scope, accountId])) };
}
async function sealTicket(key, client, accountId, refresh) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(binding(iv, client, accountId), key, encode(refresh));
  return 'v1.' + pack([...iv, ...new Uint8Array(ciphertext)]);
}
async function openTicket(key, { client, accountId, ticket }) {
  const data = ticket.slice(3);
  const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  if (pack(bytes) !== data) return null;
  const clear = await crypto.subtle.decrypt(binding(bytes.slice(0, 12), client, accountId), key, bytes.slice(12));
  return new TextDecoder('utf-8', { fatal: true }).decode(clear);
}
async function verifyCode(input) {
  const remember = input.remember === true;
  if (Object.keys(input).length !== (remember ? 5 : 4) ||
      !text(input.code) || !nonce(input.state) || !nonce(input.verifier)) return false;
  const prefix = remember ? 'lookleaf:v1:remember:' : 'lookleaf:v1:';
  const proof = await crypto.subtle.digest('SHA-256', encode(prefix + input.verifier));
  return Array.from(new Uint8Array(proof), n => n.toString(16).padStart(2, '0')).join('') === input.state;
}

// A generic gateway error must never cause the browser to forget a saved grant.
const rejected = status => new Response(null, { status, headers: { ...headers, 'X-Lookleaf-Renewal': 'rejected' } });

export async function session(request, env, send = fetch) {
  if (request.method !== 'POST') return fail(405, 'POST');
  if (request.url !== origin + '/oauth/session' || request.headers.get('Origin') !== origin ||
      request.headers.get('Content-Type') !== 'application/json' ||
      Number(request.headers.get('Content-Length')) > limit) return fail(400);
  try {
    if (!configured(env)) return fail(503);
    const input = await payload(request).catch(() => null);
    if (input?.client !== env.GOOGLE_CLIENT_ID) return fail(401);
    const renewing = Object.hasOwn(input, 'ticket');
    let grant, key;
    if (renewing) {
      if (Object.keys(input).length !== 3 || !account(input.accountId) ||
          !text(input.ticket, 2800) || !/^v1\.[\w-]{39,}$/.test(input.ticket)) return fail(401);
      key = await ticketKey(env);
      const refresh = await openTicket(key, input).catch(() => null);
      if (!text(refresh, 2048)) return rejected(401);
      grant = { grant_type: 'refresh_token', refresh_token: refresh };
    } else {
      if (!await verifyCode(input)) return fail(401);
      grant = { grant_type: 'authorization_code', code: input.code, code_verifier: input.verifier, redirect_uri: callback };
    }

    // The provider verifies PKCE and consumes the single-use code. Never
    // follow redirects carrying credentials or retry an uncertain exchange.
    const options = { redirect: 'error', signal: AbortSignal.timeout(15000) };
    const started = Date.now();
    const result = await send('https://oauth2.googleapis.com/token', {
      ...options, method: 'POST',
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...grant,
      }),
    });
    const value = await result.json();
    if (!result.ok) {
      if (result.status !== 400 || value?.error !== 'invalid_grant') return fail(503);
      return renewing ? rejected(401) : fail(401);
    }
    if (value?.scope !== scope) return renewing && typeof value?.scope === 'string' ? rejected(403) : fail(403);
    const { access_token: token, expires_in: seconds } = value;
    if (value.token_type !== 'Bearer' || !text(token) || !Number.isInteger(seconds) ||
        seconds < 60 || seconds > 86400) return fail(503);

    const about = await send('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)', {
      ...options, headers: { Authorization: 'Bearer ' + token },
    });
    if (!about.ok) return fail(about.status === 401 ? 401 : 503);
    const { permissionId: accountId, emailAddress: email } = (await about.json()).user;
    if (!account(accountId) || !text(email, 320)) return fail(503);
    if (renewing && accountId !== input.accountId) return rejected(403);
    const output = { token, accountId, email, expires: started + seconds * 1000,
      // Apps count this from their own clock, which can be wrong.
      lifetime: Math.max(1, seconds - Math.ceil((Date.now() - started) / 1000)) };
    if (renewing || input.remember === true) {
      if (renewing && value.refresh_token === undefined) output.ticket = input.ticket;
      else if (text(value.refresh_token, 2048)) {
        output.ticket = await sealTicket(key ?? await ticketKey(env), input.client, accountId, value.refresh_token);
      } else if (renewing) return fail(503);
      else output.ticket = null;
    }
    return Response.json(output, { headers });
  } catch {
    return fail(503);
  }
}

export const onRequest = ({ request, env }) => session(request, env);
