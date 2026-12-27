// Compares a running Lookleaf with the build of one exact commit. It only reads
// public pages. The release uses the same checks right after an upload.
//
//   GOOGLE_CLIENT_ID=… node .github/deploy/check.mjs https://lookleaf.weopendoers.org COMMIT
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { contentTypes, onlineOnly } from '../../build.mjs'

export const ORIGIN = 'https://lookleaf.weopendoers.org'
const SUMS = 'SHA256SUMS'
const PLAIN = [SUMS, 'release.txt']
const REQUIRED = ['index.html', 'privacy.html', 'manifest.webmanifest', 'app/app.mjs', 'config.mjs', 'sw.js', '_headers', ...PLAIN]
// Not part of the offline copy. The privacy page needs a connection.
const UNLISTED = ['sw.js', '_headers', ...PLAIN]
const SCRIPT = ['text/javascript', 'application/javascript']
const TYPES = { '.jpg': 'image/jpeg', '.webp': 'image/webp', ...contentTypes }
// Cloudflare sets its own time for these, whatever _headers says. Their names
// change with their content, and browsers ask again for sw.js by themselves.
const CACHED = ['.css', '.js', '.png', '.svg', '.jpg', '.webp', '.woff2']

export function check(condition, message) {
  if (!condition) throw new Error(message)
}
const hash = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding)
const mime = value => value?.split(';', 1)[0].trim().toLowerCase()

function listFiles(directory, prefix = '') {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name
    if (entry.isDirectory() && !/^[_.]|^functions$/i.test(entry.name)) return listFiles(directory, path + '/')
    const known = !/^[_.]/.test(entry.name) && Object.hasOwn(TYPES, extname(path))
    check(entry.isFile() && (known || path === '_headers' || PLAIN.includes(path)), 'The build holds a link, hosting settings or an unsupported file: ' + path)
    return [path]
  })
}

// Headers for every file, and more for some of them, as Cloudflare Pages reads them.
function readHeaders(text) {
  const rules = []
  for (const line of text.split('\n')) {
    if (line.startsWith('/')) rules.push({ pattern: new RegExp('^' + line.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'), headers: {} })
    else if (line.trim()) {
      const [, name, value] = /^ +([\w-]+): (.+)$/.exec(line) ?? []
      check(name && rules.length, 'The build has a header rule that cannot be read.')
      rules.at(-1).headers[name.toLowerCase()] = value
    }
  }
  return route => Object.assign({}, ...rules.filter(rule => rule.pattern.test(route)).map(rule => rule.headers))
}

// What a device keeps for offline use must be the whole app and nothing else.
function readOffline(files) {
  const [, version, text] = /^const version = "([0-9a-f]{64})";\nconst manifest = (\{\n[^]*?\n\});/m.exec(files.get('sw.js').toString('utf8')) ?? []
  check(version, 'The offline worker has no list of files.')
  const manifest = JSON.parse(text), listed = new Map(manifest.assets)
  check(hash(JSON.stringify(manifest)) === version && files.get('release.txt').toString('utf8') === version + '\n', 'The offline worker and release.txt name different builds.')
  const expected = [...files.keys()].filter(path => !UNLISTED.includes(path) && !onlineOnly(path))
  check(listed.size === manifest.assets.length && listed.size === expected.length, 'The offline copy and the build have different files.')
  for (const path of expected) {
    const address = path === 'index.html' ? './' : './' + path.split('/').map(encodeURIComponent).join('/')
    check(listed.get(address) === 'sha256-' + hash(files.get(path), 'base64'), 'The offline copy misses or differs in ' + path + '.')
  }
  check(Number.isInteger(manifest.compatibility) && manifest.compatibility > 0, 'The offline worker has no data format.')
  return { version, appVersion: manifest.appVersion, format: manifest.compatibility }
}

// Checks a finished dist folder against its own checksums and offline list.
export function checkBuild(directory) {
  const files = new Map(listFiles(directory).map(path => [path, readFileSync(join(directory, path))]))
  for (const path of REQUIRED) check(files.has(path), 'The build is missing ' + path + '.')
  const listed = files.get(SUMS).toString('utf8').trimEnd().split('\n').map(line => /^([0-9a-f]{64})  (.+)$/.exec(line) ?? [])
  check(listed.length === files.size - 1 && new Set(listed.map(([, , path]) => path)).size === listed.length &&
    listed.every(([, sum, path]) => files.has(path) && hash(files.get(path)) === sum), 'The build does not match SHA256SUMS.')
  const [, clientId] = /^export const GOOGLE_CLIENT_ID = ["']([^"']*)["'];?\s*$/m.exec(files.get('config.mjs').toString('utf8')) ?? []
  return { files, clientId, digest: hash(files.get(SUMS)), headersFor: readHeaders(files.get('_headers').toString('utf8')), ...readOffline(files) }
}

export function requireClient({ clientId }) {
  check(/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId ?? ''), 'The build needs GOOGLE_CLIENT_ID, the public ID of the Google web client.')
}

const isLocal = origin => /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)

async function request(send, url, redirect, read = () => {}) {
  try {
    const response = await send(url, { method: 'GET', redirect, cache: 'no-store', signal: AbortSignal.timeout(20_000) })
    return { status: response.status, headers: response.headers, body: await read(response) }
  } catch { throw new Error('No answer from ' + url.split('?')[0]) }
}

async function checkFile(origin, path, { files, headersFor }, send) {
  // Pages serves HTML without the ending and answers a missing file with the first page.
  const route = ('/' + path.split('/').map(encodeURIComponent).join('/')).replace(/^\/index\.html$/, '/').replace(/\.html$/, '')
  const { status, headers, body } = await request(send, origin + route, 'error', async response => Buffer.from(await response.arrayBuffer()))
  check(status === 200, route + ' answers with HTTP ' + status + '.')
  const type = mime(headers.get('content-type')), wanted = mime(TYPES[extname(path)])
  const allowed = path === SUMS ? ['text/plain', 'application/octet-stream'] : path === 'release.txt' ? ['text/plain'] : SCRIPT.includes(wanted) ? SCRIPT : [wanted]
  check(allowed.includes(type), route + ' has the wrong type ' + type + '.')
  check(body.equals(files.get(path)), route + ' differs from the build.')
  for (const [name, value] of Object.entries(headersFor(route))) {
    if (name === 'content-type') continue
    const actual = headers.get(name)
    const theirs = name === 'cache-control' && CACHED.includes(extname(path)) && /(^|[ ,])max-age=\d+/.test(actual)
    check(actual === value || theirs, route + ' has the wrong header ' + name + '.')
  }
}

// A made-up canceled sign-in and a plain visit. Neither reaches Google.
async function checkSignIn(send) {
  const state = randomBytes(32).toString('hex')
  const canceled = await request(send, ORIGIN + '/oauth-return?state=' + state + '&error=access_denied', 'manual')
  check(canceled.status === 303 && canceled.headers.get('location') === ORIGIN + '/#lookleaf-return=' + state + '&code=', 'A canceled Google sign-in does not return to the app.')
  const visit = await request(send, ORIGIN + '/oauth/session', 'manual')
  check(visit.status === 405 && visit.headers.get('allow') === 'POST' && !visit.headers.has('location'), '/oauth/session does not refuse GET.')
  for (const { headers } of [canceled, visit]) {
    check(headers.get('cache-control') === 'no-store' && headers.get('referrer-policy') === 'no-referrer' && headers.get('x-content-type-options') === 'nosniff',
      'The sign-in answers miss their privacy headers.')
  }
}

// Returns what was checked and what this address cannot show.
export async function checkSite(origin, build, send = fetch) {
  const local = isLocal(origin)
  const paths = [...build.files.keys()].filter(path => path !== '_headers' && !(local && PLAIN.includes(path)))
  for (let start = 0; start < paths.length; start += 8) {
    const results = await Promise.allSettled(paths.slice(start, start + 8).map(path => checkFile(origin, path, build, send)))
    const failed = results.find(result => result.status === 'rejected')
    if (failed) throw failed.reason
  }
  if (origin === ORIGIN) await checkSignIn(send)
  return { count: paths.length, signIn: origin === ORIGIN }
}

// Builds a commit away from the working tree, so local changes cannot get in.
export function buildCommit(commit, client, { directory = process.cwd(), execute = execFileSync } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lookleaf-build-')), archive = join(root, 'source.tar')
  try {
    execute('git', ['archive', '--format=tar', '-o', archive, commit, 'build.mjs', 'package.json', 'src'], { cwd: directory, stdio: 'pipe' })
    execute('tar', ['-xf', archive, '-C', root], { stdio: 'pipe' })
    execute(process.execPath, ['build.mjs'], { cwd: root, stdio: 'pipe', env: { PATH: process.env.PATH, ...(client ? { GOOGLE_CLIENT_ID: client } : {}) } })
    return checkBuild(join(root, 'dist'))
  } finally { rmSync(root, { recursive: true, force: true }) }
}

export function fullCommit(name, { directory = process.cwd(), execute = execFileSync } = {}) {
  try { return execute('git', ['rev-parse', '--verify', '--end-of-options', name + '^{commit}'], { cwd: directory, encoding: 'utf8', stdio: 'pipe' }).trim() }
  catch { throw new Error('This checkout has no commit ' + name + '.') }
}

async function main([address, name = 'HEAD']) {
  let origin
  try { origin = new URL(address).origin } catch { /* Said below. */ }
  check(origin && (origin.startsWith('https://') || isLocal(origin)), 'Give an https address or a local one, and then the commit.')
  const commit = fullCommit(name), build = buildCommit(commit, process.env.GOOGLE_CLIENT_ID)
  if (!isLocal(origin)) requireClient(build)
  const { count, signIn } = await checkSite(origin, build)
  console.log(`${origin} serves commit ${commit}: version ${build.appVersion}, data format ${build.format}, ${count} files, checksums sha256:${build.digest}.`)
  if (!signIn) console.log('Not checked here: the sign-in routes answer only at ' + ORIGIN + '.')
  if (isLocal(origin)) console.log('Not checked here: ' + PLAIN.join(' and ') + ', which the local preview does not serve.')
}

if (import.meta.main) {
  try { await main(process.argv.slice(2)) }
  catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
