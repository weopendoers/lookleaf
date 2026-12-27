const version = BUILD_VERSION;
const manifest = BUILD_MANIFEST;
const offered = { version, manifest };
const initialSelection = { current: offered };
const scope = self.registration.scope;
const prefix = `lookleaf-shell:${encodeURIComponent(scope)}:`;
const settings = `lookleaf-updates:${encodeURIComponent(scope)}`;
const indexURL = new URL('./index.html', scope).href;
const stateURL = new URL('./.offline-selection', scope).href;
const formatURL = new URL('./.offline-format', scope).href;
const bytes = new TextEncoder();
class IncompatibleFormat extends Error {}

async function digest(data) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

// The number rises with a change to stored data that older builds cannot read.
// A build can take over from an older number and never from a newer one.
function readable(format) {
  return Number.isInteger(format) && format >= 1 && format <= manifest.compatibility;
}

async function validate(build) {
  const { manifest: data, version: hash } = build;
  if (!readable(data.compatibility)) throw new IncompatibleFormat('Different journal format');
  const actual = await digest(bytes.encode(JSON.stringify(data)));
  if (Array.from(actual, n => n.toString(16).padStart(2, '0')).join('') !== hash) {
    throw new Error('Invalid offline release');
  }
  const urls = new Map();
  for (const [path, integrity] of data.assets) {
    const url = new URL(path, scope);
    if (!url.href.startsWith(scope) || url.search || url.hash || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity)) {
      throw new Error('Invalid offline asset');
    }
    urls.set(url.href, integrity);
  }
  if (!urls.has(scope) || urls.size !== data.assets.length) throw new Error('Invalid shell');
  return urls;
}

async function readState() {
  const [saved, marker] = await Promise.all([stateURL, formatURL].map(url =>
    caches.match(url, { cacheName: settings })));
  const format = marker ? await marker.text() : null;
  if (format !== null && (!readable(Number(format)) || format !== String(Number(format)))) {
    throw new IncompatibleFormat('Different journal format');
  }
  if (!saved) return marker ? null : initialSelection;
  const state = await saved.json().catch(() => null);
  const declared = state?.current?.manifest?.compatibility;
  if (declared !== undefined && !readable(declared)) {
    throw new IncompatibleFormat('Different journal format');
  }
  // An interrupted commit can leave a newer marker beside an older shell.
  // Require explicit recovery instead of launching either choice implicitly.
  if (String(declared) !== format) return null;
  try { await validate(state?.current); }
  catch { return null; }
  if (state.previous?.manifest?.compatibility !== declared) delete state.previous;
  return state;
}

async function saveState(state) {
  const cache = await caches.open(settings);
  const format = state.current.manifest.compatibility;
  const marker = await cache.match(formatURL);
  const current = marker && await marker.text();
  if (marker && !(Number(current) <= format)) {
    throw new IncompatibleFormat('Cannot switch to an older journal format');
  }
  if (state.previous?.manifest?.compatibility !== format) delete state.previous;
  // Advance the downgrade barrier first. A failed selection write then
  // leaves an explicit recovery path, never an old reader for newer data.
  if (current !== String(format)) await cache.put(formatURL, new Response(String(format)));
  await cache.put(stateURL, Response.json(state));
}

async function download(url, integrity) {
  const response = await fetch(new Request(url, {
    integrity, cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(8000),
  }));
  if (!await matches(response.clone(), integrity)) throw new Error('Invalid download');
  return response;
}

async function checkedBytes(response, integrity) {
  if (!response || response.status !== 200 || response.redirected) return null;
  try {
    const data = await response.arrayBuffer();
    const hash = await digest(data);
    return 'sha256-' + btoa(String.fromCharCode(...hash)) === integrity ? data : null;
  } catch { return null; }
}

const matches = async (response, integrity) => !!await checkedBytes(response, integrity);

async function verify(build, repair = false) {
  const urls = await validate(build);
  const cache = await caches.open(prefix + build.version);
  const results = await Promise.allSettled([...urls].map(async ([url, integrity]) => {
    if (await matches(await cache.match(url), integrity)) return;
    if (!repair) throw new Error('Incomplete offline copy');
    await cache.put(url, await download(url, integrity));
  }));
  // Finish all writes before removing an unsuccessful installation.
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Check compatibility before downloading any replacement files.
    await readState();
    const name = prefix + version;
    const existed = (await caches.keys()).includes(name);
    try {
      await verify(offered, true);
    } catch (error) {
      if (!existed) await caches.delete(name);
      throw error;
    }
  })());
});

let selected;
async function select(build) {
  selected = { build, urls: await validate(build) };
  return selected;
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const state = await readState();
    // Leave damaged metadata and all existing caches intact until explicit recovery.
    if (!state) return;
    // Browser activation after closing all tabs must respect the user's selection.
    await saveState({ worker: version, current: state.current, previous: state.previous, recovered: state.recovered });
    await select(state.current);
    // A subsequent install can already have opened its cache. Never prune newer names.
    const names = await caches.keys();
    const end = names.indexOf(prefix + version);
    const keep = [state.current.version, state.previous?.version];
    for (const key of names.slice(0, Math.max(0, end))) {
      if (key.startsWith(prefix) && !keep.includes(key.slice(prefix.length))) await caches.delete(key);
    }
  })());
});

function appWindow(client) {
  const url = new URL(client.url);
  url.search = url.hash = '';
  return url.href === scope || url.href === indexURL;
}

function background(client) {
  return client.visibilityState === 'hidden' && client.focused === false;
}

async function windowsInScope() {
  return (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter(client => client.url.startsWith(scope));
}

function identity(build) {
  return build && { id: build.version, version: build.manifest?.appVersion };
}

// An interrupted switch expires with the worker. An ordinary reopen cannot consume it.
let prepared;
async function handleMessage(data, source) {
  const state = await readState();
  if (!state) return 'unavailable';
  if (data.type === 'lookleaf-status' || data.type === 'lookleaf-verify') {
    const repair = data.type === 'lookleaf-verify';
    const update = state.current.version !== version ? usable(offered, repair) : undefined;
    const [offlineReady, updateReady, previousReady] = await Promise.all([
      usable(state.current, repair), update,
      state.previous?.version === version
        ? validate(state.previous).then(() => update, () => false)
        : state.previous && usable(state.previous, repair),
    ]);
    return {
      current: identity(state.current), previous: previousReady ? identity(state.previous) : undefined,
      offered: identity(offered), offlineReady, updateReady, previousReady, recovered: !!state.recovered,
    };
  }
  const rollback = data.type === 'lookleaf-rollback';
  const target = rollback ? state.previous : offered;
  if (!target || data.id !== target.version || !appWindow(source) ||
      typeof data.attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(data.attempt)) return 'unavailable';
  try { await verify(target); }
  catch { return 'damaged'; }
  const windows = await windowsInScope();
  // A browser can retain a hidden client after all exposed tabs close.
  // Only a fix within one version may leave it open.
  const from = state.current.manifest.appVersion;
  const to = manifest.appVersion;
  const compatible = !rollback && source.visibilityState === 'visible' &&
    state.current.manifest.compatibility === manifest.compatibility &&
    from === to;
  const idle = new Set(compatible ? windows.filter(c => c.id !== source.id && background(c)).map(c => c.id) : []);
  const active = windows.filter(c => !idle.has(c.id));
  if (active.length !== 1 || active[0].id !== source.id) return 'other-tabs';

  prepared = { source: source.id, idle, attempt: data.attempt, from: state.current.version,
    id: target.version, expires: Date.now() + 30000 };
  if (state.worker !== version) {
    await self.skipWaiting();
    return 'activating';
  }
  return 'reload';
}

// Serialize navigation and selection changes within this worker.
let queue = Promise.resolve();
function serialized(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

self.addEventListener('message', event => {
  const { source, data } = event;
  const reply = event.ports[0];
  if (source?.type !== 'window' || !source.url.startsWith(scope)) return;
  if (data?.type === 'lookleaf-cancel') {
    event.waitUntil(serialized(() => {
      if (prepared?.source === source.id && prepared.attempt === data.attempt) prepared = undefined;
    }));
    return;
  }
  if (!reply || !['lookleaf-status', 'lookleaf-verify',
    'lookleaf-activate', 'lookleaf-rollback'].includes(data?.type)) return;
  event.waitUntil(serialized(() => handleMessage(data, source))
    .then(result => reply.postMessage(result), () => reply.postMessage('unavailable')));
});

async function usable(build, repair = false) {
  if (!build) return false;
  try { await verify(build, repair); return true; }
  catch { return false; }
}

// Bind recovery to the client that received the error page. Only its next navigation
// can use the form, and the one-time value stays out of URLs and persisted state.
let recovery;
function recoverySender(event, challenge, windows) {
  if (!challenge || challenge.expires <= Date.now()) return false;
  if (event.clientId && event.clientId !== challenge.source) return false;
  if (event.replacesClientId && event.replacesClientId !== challenge.source) return false;
  if (!windows.length) return event.replacesClientId === challenge.source;
  return windows.length === 1 && windows[0].id === challenge.source;
}

async function navigate(event) {
  const plan = prepared;
  const challenge = recovery;
  prepared = recovery = undefined;
  const params = new URL(event.request.url).searchParams;
  const windows = await windowsInScope();
  const alone = windows.every(client =>
    client.id === event.replacesClientId || client.id === event.resultingClientId);
  const recover = event.request.method === 'POST';
  const state = await readState();
  if (recover) {
    const request = event.request;
    if (!recoverySender(event, challenge, windows) ||
        request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
        await request.text() !== 'proof=' + challenge.proof) throw new Error('Request a fresh recovery page');
  } else if (!state) throw new Error('Damaged offline selection');
  const { current, previous } = state ?? initialSelection;
  let target = current;
  // Some browsers omit replacesClientId while still listing the outgoing window.
  // Only the exact sender may stand in for that missing ID on a confirmed switch.
  const switching = plan && windows.filter(c => !plan.idle.has(c.id) || !background(c));
  const sameSource = plan && (event.replacesClientId
    ? event.replacesClientId === plan.source &&
      switching.every(c => c.id === plan.source || c.id === event.resultingClientId)
    : (!event.clientId || event.clientId === plan.source) &&
      switching.length === 1 && switching[0].id === plan.source);
  if (sameSource && plan.expires > Date.now() && plan.from === current.version &&
      params.get('lookleaf-switch') === plan.attempt) {
    if (plan.id === version) target = offered;
    else if (plan.id === previous?.version) target = previous;
  }
  if (target.version === current.version || !await usable(target)) target = current;
  // Verification can outlast a background window's idle state.
  if (target !== current && plan?.idle.size && (await windowsInScope()).some(c =>
    c.id !== plan.source && c.id !== event.resultingClientId &&
    (!plan.idle.has(c.id) || !background(c)))) target = current;
  let recovered = target === current && state?.recovered;
  // Repair only matching bytes. If that fails, switch the entire shell as a unit.
  if (target === current && !await usable(current, true)) {
    if (!alone && !recover) throw new Error('Close other windows before recovery');
    if (await usable(previous)) {
      target = previous;
      recovered = true;
    } else if (recover && current.version !== version && await usable(offered, true)) {
      target = offered;
      recovered = false;
    } else throw new Error('Offline files unavailable');
  }
  if (!state || target !== current) {
    // Network repair can outlast the challenge or another window can open.
    if (recover && !recoverySender(event, challenge, await windowsInScope())) throw new Error('Retry recovery');
    await saveState({ worker: version, current: target, previous: state?.current, recovered });
    if (previous && previous.version !== target.version && previous.version !== version) {
      await caches.delete(prefix + previous.version).catch(() => {});
    }
  }
  await select(target);
  const page = await caches.match(scope, { cacheName: prefix + target.version });
  if (!page) throw new Error('No offline entry page');
  return page;
}

function recoveryPage(error, event) {
  let action = '';
  if (error instanceof IncompatibleFormat) {
    action = '<p>This build uses a different journal format. Keep your backup and follow the upgrade instructions.</p>';
  } else if (event.resultingClientId) {
    recovery = { source: event.resultingClientId, proof: crypto.randomUUID(), expires: Date.now() + 60000 };
    action = `<form method="post" action="./?recover=${version}">
      <button name="proof" value="${recovery.proof}">Verify and open the downloaded build</button>
    </form>`;
  }
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Reopen Lookleaf</title><main><h1>Lookleaf needs its app files</h1>
    <p>Keep your browser data. Clearing it can erase your journal.</p>
    <p>Finish your work in other Lookleaf windows and close them. Reconnect and try again.</p>
    <p><a href="./">Try again</a></p>
    ${action}</main></html>`, {
    status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" },
  });
}

async function asset(request) {
  if (!selected) {
    const state = await readState();
    if (!state) throw new Error('Damaged offline selection');
    await select(state.current);
  }
  const { build, urls } = selected;
  const integrity = urls.get(request.url);
  if (!integrity) return fetch(request);
  const cache = await caches.open(prefix + build.version);
  const cached = await cache.match(request.url);
  // Check and send the same bytes. Chrome can abort the second half of a cloned
  // stream, which leaves a refreshed page without its scripts.
  const bytes = cached && await checkedBytes(cached, integrity);
  if (bytes) {
    const response = new Response(bytes, { headers: cached.headers });
    // These describe the transfer from the server, not the stored bytes.
    response.headers.delete('content-encoding');
    response.headers.delete('content-length');
    return response;
  }
  const response = await download(request.url, integrity);
  await cache.put(request.url, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.headers.has('authorization') || request.headers.has('range') || !request.url.startsWith(scope)) return;
  const recoveryPost = request.method === 'POST' && request.mode === 'navigate' &&
    request.url === scope + '?recover=' + version;
  if (request.method !== 'GET' && !recoveryPost) return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    if (url.href === scope || url.href === indexURL) {
      event.respondWith(serialized(() => navigate(event).catch(error => recoveryPage(error, event))));
    }
    return;
  }
  if (url.search || url.hash || (selected && !selected.urls.has(url.href))) return;
  if (/\.(?:css|m?js|jpg|png|svg|woff2|txt|webmanifest|html)$/.test(url.pathname)) event.respondWith(asset(request));
});
