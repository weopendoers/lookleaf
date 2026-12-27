// Serves a normal build next to a simulated Google sign-in, Drive and Drive page.
// Test tooling with fictional accounts only. Never publish its output.
// Usage: LOOKLEAF_PORT=47931 node browser/drive-bench/bench.mjs
// The app uses that port, Google the next one, and the control page the one after.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Drive, FOLDER, Google, newFaults } from './drive.mjs';
import * as pages from './pages.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const client = '123456789-fictional.apps.googleusercontent.com';
const env = { GOOGLE_CLIENT_ID: client, GOOGLE_CLIENT_SECRET: 'fictional-secret-for-tests' };
const local = port => `http://127.0.0.1:${port}`;

// Point a copy of the source at this machine, then run the usual build. The
// checked-in source stays as it is, and the copy has no Google address left.
async function buildCopy(source, appOrigin, googleOrigin) {
  const directory = await mkdtemp(join(tmpdir(), 'lookleaf-drive-bench-'));
  for (const name of ['src', 'functions', 'build.mjs', 'server.mjs', 'package.json']) await cp(join(source, name), join(directory, name), { recursive: true });
  const scope = 'https://www.googleapis.com/auth/drive.file', kept = 'fictional:scope';
  const files = (await readdir(directory, { recursive: true })).filter(name => /\.m?js$/.test(name));
  for (const name of files) {
    const path = join(directory, name), before = await readFile(path, 'utf8');
    const after = before.replaceAll(scope, kept)
      .replaceAll(/https:\/\/(?:www\.googleapis|accounts\.google|oauth2\.googleapis|drive\.google)\.com/g, googleOrigin)
      .replaceAll('https://lookleaf.weopendoers.org', appOrigin).replaceAll(' https://api.openai.com', '').replaceAll(kept, scope);
    if (after !== before) await writeFile(path, after);
    if (/^(?:src|functions|build)/.test(name) && /https:\/\/[\w.]*google(?:apis)?\.com/.test(after.replaceAll(scope, ''))) throw new Error('A Google address remains in ' + name);
  }
  const built = spawnSync(process.execPath, [join(directory, 'build.mjs')], { env: { ...process.env, GOOGLE_CLIENT_ID: client }, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(built.stderr);
  const load = name => import(pathToFileURL(join(directory, name)));
  return { directory, ...await load('server.mjs'), session: (await load('functions/oauth/session.js')).session, callback: (await load('functions/oauth-return.js')).onRequest };
}

async function read(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}
const listen = (server, port) => new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
async function send(response, web) {
  response.writeHead(web.status, Object.fromEntries(web.headers));
  response.end(Buffer.from(await web.arrayBuffer()));
}

export function sampleAccounts() {
  return [new Drive({ email: 'robin.vale@example.com', name: 'Robin Vale' }), new Drive({ email: 'robin.work@example.com', name: 'Robin at work' })];
}

// Another build of the app, such as an older version, can use the same Google.
// host: device unlock needs a name such as localhost and not an address.
export async function startApp({ port, google, googleOrigin, source = root, host }) {
  const appOrigin = host ? `http://${host}:${port}` : local(port);
  const app = await buildCopy(source, appOrigin, googleOrigin);
  const files = await app.previewServer(join(app.directory, 'dist'));
  // The real server functions run here and reach only the simulated provider.
  const provider = async (target, options = {}) => {
    if (options.method === 'POST') {
      try { return Response.json(google.token(options.body)); }
      catch (error) { return Response.json({ error: error.reason }, { status: 400 }); }
    }
    const result = await google.api({ method: 'GET', url: new URL(target), headers: { authorization: options.headers.Authorization }, body: Buffer.alloc(0) });
    return new Response(result.body, result);
  };
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, appOrigin);
      if (url.pathname === '/oauth/session') {
        if (google.faults.offline) return request.socket.destroy();
        const body = await read(request);
        return await send(response, await app.session(new Request(url, { method: request.method, headers: request.headers, body: body.length ? body : undefined }), env, provider));
      }
      if (url.pathname === '/oauth-return') return await send(response, await app.callback({ request: new Request(url), env }));
      files.emit('request', request, response);
    } catch { request.socket.destroy(); }
  });
  await listen(server, port);
  return { origin: appOrigin, async close() {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    await rm(app.directory, { recursive: true, force: true });
  } };
}

export async function startBench({ port = 47931, drives = sampleAccounts(), source, tokenSeconds, host } = {}) {
  const googleOrigin = local(port + 1);
  const google = new Google({ drives, base: googleOrigin, tokenSeconds });
  const app = await startApp({ port, google, googleOrigin, source, host });
  const googleServer = createServer((request, response) => void serveGoogle(google, request, response).catch(error => {
    if (error.drop) return request.socket.destroy();
    response.writeHead(500).end(error.stack);
  }));
  const control = createServer((request, response) => void serveControl(google, request, response).catch(error => response.writeHead(400).end(error.message)));
  await listen(googleServer, port + 1);
  await listen(control, port + 2);
  return { google, app: app.origin, drive: googleOrigin + '/drive/my-drive', control: local(port + 2), async close() {
    for (const server of [googleServer, control]) {
      server.closeAllConnections();
      await new Promise(done => server.close(done));
    }
    await app.close();
  } };
}

async function serveGoogle(google, request, response) {
  const url = new URL(request.url, google.base), { pathname } = url;
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Max-Age': '600',
    'Access-Control-Allow-Headers': 'authorization, content-type, content-range, if-match, x-upload-content-type, x-upload-content-length',
    'Access-Control-Expose-Headers': 'Location, Range, ETag' };
  if (/^\/(?:upload\/)?drive\/v3\//.test(pathname)) {
    if (request.method === 'OPTIONS') return response.writeHead(204, cors).end();
    const result = await google.api({ method: request.method, url, headers: request.headers, body: await read(request) });
    response.writeHead(result.status, { ...cors, ...result.headers });
    return response.end(result.body);
  }
  const form = new URLSearchParams(request.method === 'POST' ? (await read(request)).toString() : '');
  const html = text => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(text);
  const go = (target, cookie) => response.writeHead(303, { Location: target, ...(cookie ? { 'Set-Cookie': 'account=' + encodeURIComponent(cookie) + '; Path=/' } : {}) }).end();

  if (pathname.startsWith('/o/oauth2/v2/auth')) {
    const query = url.searchParams, back = new URL(query.get('redirect_uri'));
    if (!['127.0.0.1', 'localhost'].includes(back.hostname)) return response.writeHead(400).end('Unknown redirect address');
    const finish = fields => {
      back.search = new URLSearchParams({ state: query.get('state'), ...fields });
      return go(back.href, form.get('email'));
    };
    if (pathname.endsWith('/cancel')) return finish({ error: 'access_denied' });
    const drive = google.drives.get(form.get('email'));
    const base = '/o/oauth2/v2/auth', search = url.search;
    if (!drive) return html(pages.chooseAccount([...google.drives.values()], base + search, {}));
    const picking = query.get('trigger_onepick') === 'true';
    const grant = { scope: query.get('scope'), redirect: query.get('redirect_uri'), challenge: query.get('code_challenge'), offline: query.get('access_type') === 'offline' };
    // An account that already allowed the app returns at once unless consent is requested.
    if (pathname === base && (picking || !drive.granted || query.get('prompt').includes('consent'))) {
      const folders = picking && drive.children(drive.root).filter(file => file.mimeType === FOLDER && !drive.trashed(file));
      return html(pages.consent(drive, base + '/allow' + search, base + '/cancel' + search, {}, { granular: google.granular, folders }));
    }
    const picked = form.get('picked') || undefined;
    const allowed = pathname === base || !google.granular || form.get('allow') === 'yes';
    return finish({ code: google.authorize(drive.email, grant, { allowed, picked }), ...(picked ? { picked_file_ids: picked } : {}) });
  }

  if (pathname === '/drive/signin') return go('/drive/my-drive', form.get('email'));
  const cookie = /(?:^|; )account=([^;]+)/.exec(request.headers.cookie ?? '')?.[1];
  const drive = google.drives.get(decodeURIComponent(cookie ?? ''));
  if (!drive || pathname === '/drive/switch') return html(pages.chooseAccount([...google.drives.values()], '/drive/signin', {}, 'to continue to Google Drive'));
  drive.purge();
  if (pathname === '/account/revoke') { google.revoke(drive.email); return html(pages.account(drive, 'Lookleaf no longer has access.')); }
  if (pathname === '/account') return html(pages.account(drive));
  if (pathname === '/drive/act') return driveAction(drive, form, go);
  const [, , view, fileId] = pathname.split('/'), file = drive.files.get(fileId), notice = url.searchParams.get('done');
  if (view === 'my-drive') return html(pages.folder(drive, null, notice));
  if (view === 'trash') return html(pages.trash(drive, notice));
  if (view === 'storage') return html(pages.storage(drive));
  if (view === 'delete') return html(pages.confirmDelete(drive, file));
  if (!file) return response.writeHead(404, { 'Content-Type': 'text/html' }).end(pages.page('Error 404', '<main><h1>Sorry, the file you have requested does not exist.</h1><a href="/drive/my-drive">My Drive</a></main>'));
  if (view === 'folders') return html(drive.trashed(file) ? pages.trash(drive, 'This folder is in the trash.') : pages.folder(drive, file, notice));
  if (view === 'move') return html(pages.move(drive, file));
  if (view === 'file') return html(pages.preview(drive, file));
  if (view === 'content') return response.writeHead(200, { 'Content-Type': file.mimeType }).end(file.bytes);
  response.writeHead(404).end();
}

function driveAction(drive, form, go) {
  const file = drive.files.get(form.get('id')), action = form.get('action'), value = form.get('value')?.trim();
  const inside = parent => parent && drive.files.has(parent) ? '/drive/folders/' + parent : '/drive/my-drive';
  const back = (target, text) => go(target + '?done=' + encodeURIComponent(text));
  if (action === 'new') { if (value) drive.create({ name: value, parents: [form.get('id')], mimeType: FOLDER }, undefined, false); return go(inside(form.get('id'))); }
  if (action === 'free') { drive.other = 0; return go('/drive/storage'); }
  if (action === 'delete') {
    for (const item of file ? [file] : [...drive.files.values()].filter(entry => entry.trashedAt)) drive.remove(item.id);
    return back('/drive/trash', 'Deleted forever.');
  }
  if (!file) return go('/drive/my-drive');
  const { parent, name } = file;
  if (action === 'trash') { drive.trash(file.id); return back(inside(parent), '“' + name + '” moved to trash.'); }
  if (action === 'restore') { drive.restore(file.id); return back('/drive/trash', '“' + name + '” restored.'); }
  if (action === 'rename' && value) drive.change(file, { name: value });
  if (action === 'move') drive.change(file, { parent: value });
  if (action === 'share' && value) drive.change(file, { people: [...file.people, value] });
  if (action === 'unshare') drive.change(file, { people: [] });
  return back(inside(parent), 'Done.');
}

// For whoever runs the bench. People trying the app never see this.
export function applyControl(google, { account = [...google.drives.keys()][0], faults, reset, expire, revoke, granular, refuseRestore, tokenSeconds, storage, drive: act, load }) {
  if (reset) google.faults = newFaults();
  if (faults) for (const [name, value] of Object.entries(faults)) {
    if (!Object.hasOwn(google.faults, name)) throw new Error('Unknown fault ' + name);
    google.faults[name] = value;
  }
  if (expire) google.expire();
  if (revoke) google.revoke(account);
  if (granular !== undefined) google.granular = granular;
  if (refuseRestore !== undefined) google.refuseRestore = refuseRestore;
  if (tokenSeconds) google.tokenSeconds = tokenSeconds;
  if (load) google.load(load);
  const drive = google.drives.get(account);
  if (storage === 'full') drive.other = drive.limit - drive.usage() + drive.other;
  if (storage === 'free') drive.other = 0;
  for (const [action, path, value] of act ?? []) {
    const file = action === 'delete' || action === 'restore' ? [...drive.files.values()].find(item => drive.path(item) === path) : drive.find(path);
    if (action === 'create') { drive.create({ name: path, mimeType: FOLDER }, undefined, false); continue; }
    if (!file) throw new Error('No such file ' + path);
    if (action === 'trash') drive.trash(file.id);
    if (action === 'restore') drive.restore(file.id);
    if (action === 'delete') drive.remove(file.id);
    if (action === 'rename') drive.change(file, { name: value });
    if (action === 'move') drive.change(file, { parent: value ? drive.find(value).id : drive.root });
    if (action === 'share') drive.change(file, { people: value ? [value] : [] });
  }
}

async function serveControl(google, request, response) {
  const json = value => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value, null, 1));
  if (request.method === 'POST') {
    const body = await read(request);
    applyControl(google, JSON.parse(request.headers['content-type']?.includes('form') ? new URLSearchParams(body.toString()).get('command') : body));
  } else if (request.url === '/save') return json(google.save());
  else if (request.url !== '/state') {
    const commands = [{ reset: true }, { faults: { offline: true } }, { faults: { delay: 8000 } }, { expire: true }, { revoke: true }, { storage: 'full' }, { storage: 'free' },
      { faults: { status: 429, reason: 'rateLimitExceeded' } }, { faults: { status: 503 } }, { faults: { cut: 'before' } }, { faults: { cut: 'after' } }, { granular: true }];
    return response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pages.page('Bench control', '<main><h1>Bench control</h1><p><a href="/state">State</a></p>' +
      commands.map(command => `<form method="post"><input type="hidden" name="command" value="${pages.esc(JSON.stringify(command))}"><button>${pages.esc(JSON.stringify(command))}</button></form>`).join('') + '</main>'));
  }
  return json({ faults: google.faults, log: google.log.slice(-40), drives: [...google.drives.values()].map(drive => ({ email: drive.email, granted: drive.granted, usage: drive.usage(), limit: drive.limit,
    files: [...drive.files.values()].map(file => ({ path: drive.path(file), id: file.id, size: file.bytes?.length, trashed: drive.trashed(file), shared: drive.shared(file), created: file.createdTime, appProperties: file.appProperties })) })) });
}

if (import.meta.main) {
  const port = Number(process.env.LOOKLEAF_PORT || 47931);
  const bench = await startBench({ port, source: process.env.LOOKLEAF_SOURCE });
  console.log(`App ${bench.app}/\nDrive ${bench.drive}\nControl ${bench.control}/`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void bench.close().then(() => process.exit()));
}
