// A simulated Google account and Drive for tests. It holds fictional data in
// memory and answers exactly the calls Lookleaf makes. Nothing here ships.
import { createHash, randomBytes } from 'node:crypto';

export const FOLDER = 'application/vnd.google-apps.folder';
const GiB = 1024 ** 3;
const DAY = 86_400_000;
const id = (size = 24) => randomBytes(size).toString('base64url');
const failure = (status, reason, message = reason) => Object.assign(new Error(message), { status, reason });

// Drive search expressions, limited to the operators the app sends.
export function parseQuery(text) {
  const tokens = text.match(/'(?:[^'\\]|\\.)*'|[A-Za-z]+|[(){}=]/g) ?? [];
  let at = 0;
  const next = expected => {
    const token = tokens[at++];
    if (expected && token !== expected) throw failure(400, 'invalid', 'Invalid query near ' + token);
    return token;
  };
  const value = () => {
    const token = next();
    if (!token?.startsWith("'")) throw failure(400, 'invalid', 'Expected a quoted value');
    return token.slice(1, -1).replace(/\\(.)/g, '$1');
  };
  function term() {
    if (tokens[at] === '(') {
      next();
      const inner = any();
      next(')');
      return inner;
    }
    if (tokens[at]?.startsWith("'")) {
      const parent = value();
      next('in');
      next('parents');
      return (file, drive) => file.parent === (parent === 'root' ? drive.root : parent);
    }
    const field = next();
    if (field === 'appProperties') {
      for (const word of ['has', '{', 'key', '=']) next(word);
      const key = value();
      for (const word of ['and', 'value', '=']) next(word);
      const wanted = value();
      next('}');
      return file => file.appProperties?.[key] === wanted;
    }
    next('=');
    if (field === 'trashed') {
      const wanted = next() === 'true';
      return (file, drive) => drive.trashed(file) === wanted;
    }
    if (field !== 'name' && field !== 'mimeType') throw failure(400, 'invalid', 'Unsupported field ' + field);
    const wanted = value();
    return file => file[field] === wanted;
  }
  function all() {
    const parts = [term()];
    while (tokens[at] === 'and') { next(); parts.push(term()); }
    return (file, drive) => parts.every(part => part(file, drive));
  }
  function any() {
    const parts = [all()];
    while (tokens[at] === 'or') { next(); parts.push(all()); }
    return (file, drive) => parts.some(part => part(file, drive));
  }
  const result = any();
  if (at !== tokens.length) throw failure(400, 'invalid', 'Invalid query');
  return result;
}

export class Drive {
  constructor({ email, name, limit = 15 * GiB, other = 0, saved } = {}) {
    Object.assign(this, { email, name, limit, other, root: '0A' + id(12), permissionId: createHash('sha256').update(email).digest('hex').slice(0, 20),
      granted: false, files: new Map() }, saved);
  }

  parent(file) { return this.files.get(file.parent); }
  chain(file) {
    const result = [];
    for (let current = file; current; current = this.parent(current)) result.push(current);
    return result;
  }
  // A trashed folder also marks everything inside it as trashed.
  trashed(file) { return this.chain(file).some(item => item.trashedAt); }
  // Assumption: items inside a shared folder report shared as well.
  shared(file) { return this.chain(file).some(item => item.people?.length); }
  children(parent) { return [...this.files.values()].filter(file => file.parent === parent); }
  // Trash counts toward storage until it is emptied.
  usage() { return this.other + [...this.files.values()].reduce((sum, file) => sum + (file.bytes?.length ?? 0), 0); }

  // Files in Trash disappear after 30 days.
  purge(now = Date.now()) {
    for (const file of [...this.files.values()]) if (file.trashedAt && now - file.trashedAt > 30 * DAY) this.remove(file.id);
  }
  // Drive lets an app with drive.file see only files it created or was given.
  visible(fileId) {
    const file = this.files.get(fileId);
    if (!file?.app) throw failure(404, 'notFound', 'File not found: ' + fileId);
    return file;
  }
  create({ id: fileId = id(), name = 'Untitled', parents = [this.root], mimeType = 'application/octet-stream', appProperties = {} }, bytes, app = true) {
    if (this.files.has(fileId)) throw failure(409, 'fileIdInUse');
    const parent = parents[0] === 'root' ? this.root : parents[0];
    // Assumption: Drive rejects an unknown parent as not found and accepts a trashed one.
    if (parent !== this.root && !this.files.has(parent)) throw failure(404, 'notFound', 'File not found: ' + parent);
    if (bytes && this.usage() + bytes.length > this.limit) throw failure(403, 'storageQuotaExceeded');
    const now = new Date().toISOString();
    const file = { id: fileId, name, parent, mimeType, appProperties, app, createdTime: now, modifiedTime: now, version: 1, people: [] };
    if (bytes) Object.assign(file, { bytes, sha256Checksum: createHash('sha256').update(bytes).digest('hex') });
    this.files.set(fileId, file);
    return file;
  }
  change(file, fields) {
    Object.assign(file, fields, { version: file.version + 1, modifiedTime: new Date().toISOString() });
    return file;
  }
  trash(fileId) { return this.change(this.files.get(fileId), { trashedAt: Date.now() }); }
  restore(fileId) {
    const file = this.files.get(fileId);
    // Drive puts a file back in My Drive when its folder no longer exists.
    return this.change(file, { trashedAt: undefined, ...(this.files.has(file.parent) ? {} : { parent: this.root }) });
  }
  remove(fileId) {
    for (const child of this.children(fileId)) this.remove(child.id);
    this.files.delete(fileId);
  }
  find(path) {
    return path.split('/').reduce((parent, name) => parent && this.children(parent.id ?? parent).find(file => file.name === name && !this.trashed(file)), this.root);
  }
  path(file) { return this.chain(file).reverse().map(item => item.name).join('/'); }

  describe(file) {
    const { id: fileId, name, mimeType, appProperties, createdTime, modifiedTime, sha256Checksum } = file;
    return { kind: 'drive#file', id: fileId, name, mimeType, parents: [file.parent], appProperties, createdTime, modifiedTime,
      trashed: this.trashed(file), explicitlyTrashed: Boolean(file.trashedAt), ownedByMe: true, shared: this.shared(file),
      owners: [{ permissionId: this.permissionId, emailAddress: this.email }],
      ...(file.bytes ? { size: String(file.bytes.length), sha256Checksum } : {}) };
  }

  save() {
    const { email, name, limit, other, root, permissionId, granted } = this;
    return { email, name, limit, other, root, permissionId, granted,
      files: [...this.files.values()].map(file => ({ ...file, bytes: file.bytes?.toString('base64') })) };
  }
  static load(saved) {
    const files = new Map(saved.files.map(file => [file.id, { ...file, bytes: file.bytes === undefined ? undefined : Buffer.from(file.bytes, 'base64') }]));
    return new Drive({ email: saved.email, saved: { ...saved, files } });
  }
}

function pick(record, fields) {
  if (!fields) return record;
  // Only the outer names matter here. Nested selections return the full object.
  const names = fields.replace(/\([^()]*\)/g, '').split(',');
  return Object.fromEntries(Object.entries(record).filter(([name]) => names.includes(name)));
}

function multipart(type, body) {
  const boundary = /boundary=([^;]+)/.exec(type ?? '')?.[1];
  if (!boundary) throw failure(400, 'badRequest');
  const parts = [];
  const mark = Buffer.from('--' + boundary);
  let from = body.indexOf(mark);
  while (from >= 0) {
    const to = body.indexOf(mark, from + mark.length);
    if (to < 0) break;
    const part = body.subarray(from + mark.length + 2, to - 2);
    parts.push(part.subarray(part.indexOf('\r\n\r\n') + 4));
    from = to;
  }
  if (parts.length !== 2) throw failure(400, 'badRequest');
  return { metadata: JSON.parse(parts[0]), bytes: Buffer.from(parts[1]) };
}

export const newFaults = () => ({ offline: false, delay: 0, status: 0, reason: '', cut: '', only: 'all' });

export class Google {
  constructor({ drives, base, tokenSeconds = 3600 }) {
    Object.assign(this, { base, drives: new Map(drives.map(drive => [drive.email, drive])), faults: newFaults(), tokenSeconds,
      // Assumption: Google shows no checkbox when an app asks for a single permission.
      granular: false, refuseRestore: false, codes: new Map(), access: new Map(), refresh: new Map(), uploads: new Map(), log: [] });
  }

  authorize(email, request, { allowed = true, picked } = {}) {
    const drive = this.drives.get(email);
    if (allowed) drive.granted = true;
    if (picked) drive.files.get(picked).app = true;
    const code = id();
    this.codes.set(code, { email, allowed, ...request });
    return code;
  }
  revoke(email) {
    this.drives.get(email).granted = false;
    for (const table of [this.access, this.refresh]) for (const [key, value] of table) if (value.email === email) table.delete(key);
  }
  expire() { this.access.clear(); }

  save() { return { drives: [...this.drives.values()].map(drive => drive.save()), refresh: [...this.refresh] }; }
  load({ drives, refresh }) {
    this.drives = new Map(drives.map(saved => [saved.email, Drive.load(saved)]));
    this.refresh = new Map(refresh);
    for (const table of [this.codes, this.access, this.uploads]) table.clear();
    this.log.length = 0;
    this.faults = newFaults();
    this.granular = false;
    this.refuseRestore = false;
  }

  token(form) {
    const refreshing = form.get('grant_type') === 'refresh_token';
    const grant = refreshing ? this.refresh.get(form.get('refresh_token')) : this.codes.get(form.get('code'));
    this.codes.delete(form.get('code'));
    const proof = !refreshing && createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!grant || (!refreshing && (grant.challenge !== proof || grant.redirect !== form.get('redirect_uri')))) {
      throw Object.assign(failure(400, 'invalid_grant'), { oauth: true });
    }
    const token = 'fictional-' + id();
    this.access.set(token, { email: grant.email, expires: Date.now() + this.tokenSeconds * 1000 });
    const result = { access_token: token, token_type: 'Bearer', expires_in: this.tokenSeconds, scope: grant.allowed === false ? '' : grant.scope };
    if (!refreshing && grant.offline) {
      result.refresh_token = 'fictional-refresh-' + id();
      this.refresh.set(result.refresh_token, { email: grant.email, scope: grant.scope });
    }
    return result;
  }

  // Returns {status, headers, body} or throws {drop: true} for a lost connection.
  async api({ method, url, headers, body }) {
    const { faults } = this;
    const write = method !== 'GET';
    const applies = faults.only === 'all' || (faults.only === 'write') === write;
    const entry = { at: Date.now(), method, path: url.pathname + url.search };
    this.log.push(entry);
    if (this.log.length > 2000) this.log.shift();
    const json = (value, status = 200, extra = {}) => ({ status, headers: { 'Content-Type': 'application/json; charset=UTF-8', ...extra }, body: JSON.stringify(value) });
    const lost = () => { entry.status = 'lost'; throw Object.assign(new Error('Connection lost'), { drop: true }); };
    try {
      if (applies && faults.delay) await new Promise(done => setTimeout(done, faults.delay));
      if (applies && faults.offline) lost();
      if (applies && faults.status) throw failure(faults.status, faults.reason || 'backendError');
      const bytesSent = write && url.pathname.startsWith('/upload/') && body.length > 0;
      // Cut one upload: either before Drive keeps it, or after, when only the reply is lost.
      if (bytesSent && faults.cut === 'before') { faults.cut = ''; lost(); }
      const result = this.answer({ method, url, headers, body, json });
      if (bytesSent && faults.cut === 'after') { faults.cut = ''; lost(); }
      entry.status = result.status;
      return result;
    } catch (error) {
      if (error.drop) throw error;
      if (!error.status) throw error;
      entry.status = error.status;
      return json({ error: { code: error.status, message: error.message, errors: [{ domain: 'global', reason: error.reason, message: error.message }] } }, error.status);
    }
  }

  answer({ method, url, headers, body, json }) {
    const session = this.access.get(/^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1]);
    if (!session || session.expires <= Date.now()) throw failure(401, 'authError', 'Invalid Credentials');
    const drive = this.drives.get(session.email);
    drive.purge();
    const params = url.searchParams;
    const reply = (file, status) => json(pick(drive.describe(file), params.get('fields')), status, { ETag: '"' + file.version + '"' });
    const { pathname } = url;

    if (pathname === '/drive/v3/about') return json({ user: { permissionId: drive.permissionId, emailAddress: drive.email } });
    if (pathname === '/drive/v3/files/generateIds') return json({ ids: Array.from({ length: Number(params.get('count') ?? 10) }, () => id()) });
    if (pathname === '/upload/drive/v3/files') return this.upload(drive, { method, params, headers, body, json, reply });
    if (pathname === '/drive/v3/files' && method === 'POST') return reply(drive.create(JSON.parse(body)));
    if (pathname === '/drive/v3/files') {
      const matches = parseQuery(params.get('q') ?? 'trashed = false');
      const found = [...drive.files.values()].filter(file => file.app && matches(file, drive));
      const size = Number(params.get('pageSize') ?? 100), start = Number(params.get('pageToken') ?? 0);
      return json({ files: found.slice(start, start + size).map(file => drive.describe(file)), incompleteSearch: false,
        ...(start + size < found.length ? { nextPageToken: String(start + size) } : {}) });
    }
    const fileId = /^\/drive\/v3\/files\/([\w-]+)$/.exec(pathname)?.[1];
    if (!fileId) throw failure(404, 'notFound');
    const file = drive.visible(fileId);
    if (method === 'GET' && params.get('alt') === 'media') return { status: 200, headers: { 'Content-Type': file.mimeType }, body: file.bytes };
    if (method === 'GET') return reply(file);
    if (method === 'DELETE') { drive.remove(fileId); return { status: 204, headers: {}, body: '' }; }
    if (method !== 'PATCH') throw failure(405, 'methodNotAllowed');
    if (headers['if-match'] && headers['if-match'] !== '"' + file.version + '"') throw failure(412, 'conditionNotMet');
    const { trashed, appProperties, ...rest } = JSON.parse(body);
    if (Object.keys(rest).length) throw failure(400, 'badRequest', 'Unsupported change');
    if (params.has('addParents')) {
      const to = drive.visible(params.get('addParents'));
      if (params.get('removeParents') !== file.parent) throw failure(400, 'badRequest', 'Not in that folder');
      drive.change(file, { parent: to.id });
    }
    if (trashed) drive.trash(fileId);
    if (trashed === false) {
      // Assumption: an app can restore its own files. The switch shows a refusal.
      if (this.refuseRestore) throw failure(403, 'insufficientFilePermissions');
      drive.restore(fileId);
    }
    if (appProperties) drive.change(file, { appProperties: { ...file.appProperties, ...appProperties } });
    return reply(file);
  }

  upload(drive, { method, params, headers, body, json, reply }) {
    if (method === 'POST' && params.get('uploadType') === 'multipart') {
      const { metadata, bytes } = multipart(headers['content-type'], body);
      return reply(drive.create(metadata, bytes));
    }
    if (method === 'POST') {
      const metadata = JSON.parse(body), key = id();
      const size = Number(headers['x-upload-content-length']);
      if (drive.usage() + size > drive.limit) throw failure(403, 'storageQuotaExceeded');
      if (drive.files.has(metadata.id)) throw failure(409, 'fileIdInUse');
      this.uploads.set(key, { metadata, size, parts: [], received: 0 });
      const query = new URLSearchParams({ uploadType: 'resumable', upload_id: key, fields: params.get('fields') ?? '' });
      return json({}, 200, { Location: this.base + '/upload/drive/v3/files?' + query });
    }
    const upload = this.uploads.get(params.get('upload_id'));
    if (!upload) throw failure(404, 'notFound', 'Upload session expired');
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers['content-range'] ?? '');
    if (!range || Number(range[1]) !== upload.received || Number(range[3]) !== upload.size) throw failure(400, 'badRequest');
    upload.parts.push(body);
    upload.received += body.length;
    if (upload.received < upload.size) return json({}, 308, { Range: 'bytes=0-' + (upload.received - 1) });
    this.uploads.delete(params.get('upload_id'));
    return reply(drive.create(upload.metadata, Buffer.concat(upload.parts)));
  }
}
