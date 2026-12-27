import { callback, configured, fail, headers, nonce, origin, text } from './oauth/session.js';

// The registered gateway always returns to one app. A fragment keeps the
// single-use code out of the subsequent request for the journal shell.
export function onRequest({ request, env }) {
  if (request.method !== 'GET') return fail(405, 'GET');
  const url = new URL(request.url);
  const query = url.searchParams;
  const state = query.get('state');
  if (url.origin + url.pathname === callback && query.getAll('state').length === 1 &&
      /^lookleaf-folder-[a-f0-9]{64}$/.test(state)) return configured(env) ? folderReturn() : fail(503);
  if (url.origin + url.pathname !== callback || query.getAll('state').length !== 1 || !nonce(state)) return fail(400);
  if (!configured(env)) return fail(503);
  const code = query.get('code');
  const canceled = query.has('error');
  if (!canceled && (query.getAll('code').length !== 1 || !text(code))) return fail(400);
  const destination = new URL('/', origin);
  destination.hash = new URLSearchParams({ 'lookleaf-return': state, code: canceled ? '' : code }).toString();
  return new Response(null, { status: 303, headers: { ...headers, Location: destination.href } });
}

// The picker is a separate tab. Keep the code out of storage and never
// interpolate callback parameters into HTML. Only the caller has the verifier.
function folderReturn() {
  const nonce = crypto.randomUUID()
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Drive folder</title></head>
<body><p>Return to Lookleaf to finish choosing your Drive folder. You can close this tab.</p>
<script nonce="${nonce}">
const q = new URLSearchParams(location.search)
history.replaceState(null, '', '/oauth-return')
const state = q.get('state')
const channel = new BroadcastChannel(state)
const ok = !q.has('error') && q.getAll('code').length === 1 && q.getAll('picked_file_ids').length === 1
channel.postMessage({ state, code: ok ? q.get('code') : '', id: ok ? q.get('picked_file_ids') : '' })
channel.close()
window.close()
</script></body></html>`, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; script-src 'nonce-" + nonce + "'"
  } })
}
