import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { ALWAYS, SCREENS, affected, changedSince } from '../.github/deploy/affected.mjs'
import { ORIGIN, buildCommit, checkBuild, checkSite, fullCommit } from '../.github/deploy/check.mjs'
import { checkApproval, checkFormat, checkProject, publish } from '../.github/deploy/release.mjs'
import { contentTypes } from '../build.mjs'
import { onRequest as callback } from '../functions/oauth-return.js'
import { onRequest as session } from '../functions/oauth/session.js'
import { FORMAT } from '../src/journal/model.mjs'

const root = new URL('../', import.meta.url).pathname
const client = '123-fictional.apps.googleusercontent.com'
const commit = 'a'.repeat(40), older = 'c'.repeat(40)
const first = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222'
const approved = { GITHUB_REPOSITORY: 'weopendoers/lookleaf', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: commit,
  GITHUB_ACTOR: 'jaaack-wang', GITHUB_ACTOR_ID: '74220936', TRIGGERING_ACTOR: 'jaaack-wang', GITHUB_RUN_ATTEMPT: '1', APPROVED_SHA: commit }

let work
before(() => {
  work = mkdtempSync(join(tmpdir(), 'lookleaf-release-test-'))
  cpSync(join(root, 'src'), join(work, 'src'), { recursive: true })
  for (const file of ['build.mjs', 'package.json']) cpSync(join(root, file), join(work, file))
  execFileSync(process.execPath, ['build.mjs'], { cwd: work, env: { PATH: process.env.PATH, GOOGLE_CLIENT_ID: client } })
})
after(() => rmSync(work, { recursive: true, force: true }))
function copy(t) {
  const folder = mkdtempSync(join(tmpdir(), 'lookleaf-release-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(work, 'dist'), join(folder, 'dist'), { recursive: true })
  return folder
}

// Answers like Cloudflare Pages does, with the real sign-in routes. A missing
// file gets the first page and the type that _headers gives its address.
function pages(build, change = {}) {
  const seen = []
  async function send(url, options) {
    const { origin, pathname } = new URL(url)
    seen.push(pathname)
    const context = { request: new Request(url, { method: options.method }), env: { GOOGLE_CLIENT_ID: client, GOOGLE_CLIENT_SECRET: 'fictional' } }
    let response
    if (pathname === '/oauth-return') response = callback(context)
    else if (pathname === '/oauth/session') response = await session(context)
    else {
      const path = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)), html = path + '.html'
      const found = build.files.has(path) ? path : build.files.has(html) ? html : 'index.html', headers = build.headersFor(pathname)
      if (['.css', '.js', '.png', '.svg'].includes(extname(found))) headers['cache-control'] = 'max-age=14400, no-transform'
      const type = found === 'sw.js' ? 'application/javascript' : found === 'SHA256SUMS' ? 'application/octet-stream' : contentTypes[extname(found)] ?? 'text/plain'
      response = new Response(build.files.get(found), { headers: { 'content-type': type, ...headers } })
    }
    const edit = change[pathname]
    if (!edit) return response
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(edit.headers ?? {})) if (value === null) headers.delete(name); else headers.set(name, value)
    return new Response(edit.body ?? response.body, { status: edit.status ?? response.status, headers })
  }
  return { send, seen }
}

test('a release needs the owner, main and the full commit, once', () => {
  assert.equal(checkApproval(approved), commit)
  for (const [name, value] of Object.entries({ GITHUB_REPOSITORY: 'someone/lookleaf', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/main', GITHUB_SHA: older,
    GITHUB_ACTOR: 'other', GITHUB_ACTOR_ID: '1', TRIGGERING_ACTOR: 'other', GITHUB_RUN_ATTEMPT: '2', APPROVED_SHA: commit.slice(0, 12) })) {
    assert.throws(() => checkApproval({ ...approved, [name]: value }), undefined, name)
    assert.throws(() => checkApproval({ ...approved, [name]: undefined }), undefined, name)
  }
  assert.throws(() => checkApproval({ ...approved, APPROVED_SHA: commit.toUpperCase() }))
})

test('the build is checked file by file, with its offline list', t => {
  const folder = join(copy(t), 'dist'), build = checkBuild(folder)
  assert.deepEqual([build.clientId, build.format, build.appVersion], [client, FORMAT, JSON.parse(readFileSync(join(root, 'package.json'))).version])
  const again = (change, message) => {
    const path = join(folder, change)
    writeFileSync(path, 'extra')
    assert.throws(() => checkBuild(folder), message, change)
    rmSync(path)
  }
  for (const path of ['_worker.js', '_routes.json', '_redirects', '.env', 'wrangler.toml']) again(path, /unsupported file/)
  again('extra.mjs', /SHA256SUMS/)
  symlinkSync('sw.js', join(folder, 'linked.js'))
  assert.throws(() => checkBuild(folder), /link/)
  rmSync(join(folder, 'linked.js'))
  // Also when the checksums were made again, the offline list has to agree.
  const sums = readFileSync(join(folder, 'SHA256SUMS'), 'utf8'), text = Buffer.from('export {}\n')
  writeFileSync(join(folder, 'late.mjs'), text)
  writeFileSync(join(folder, 'SHA256SUMS'), sums + execFileSync('shasum', ['-a', '256', 'late.mjs'], { cwd: folder }))
  assert.throws(() => checkBuild(folder), /offline copy/)
  rmSync(join(folder, 'late.mjs'))
  writeFileSync(join(folder, 'SHA256SUMS'), sums)
  writeFileSync(join(folder, 'ui.mjs'), 'changed')
  assert.throws(() => checkBuild(folder), /SHA256SUMS/)
})

test('the offline worker keeps every type of file that the build can hold', () => {
  const worker = readFileSync(join(root, 'src/sw.js'), 'utf8'), pattern = new RegExp(/if \(\/(.+)\/\.test\(url\.pathname\)\) event\.respondWith/.exec(worker)[1])
  for (const type of Object.keys(contentTypes)) assert.match('/file' + type, pattern)
})

test('the data format of the app and of its updates rise together', () => {
  const declared = /compatibility: (\d+)/.exec(readFileSync(join(root, 'build.mjs'), 'utf8'))[1]
  assert.equal(Number(declared), FORMAT)
})

test('every served file, header and sign-in route is compared', async () => {
  const build = checkBuild(join(work, 'dist')), { send, seen } = pages(build)
  assert.deepEqual(await checkSite(ORIGIN, build, send), { count: build.files.size - 1, signIn: true })
  for (const path of ['/', '/privacy', '/sw.js', '/release.txt', '/SHA256SUMS', '/oauth-return', '/oauth/session']) assert.ok(seen.includes(path), path)
  assert.ok(!seen.includes('/_headers'))
  const icon = [...build.files.keys()].find(path => path.startsWith('icon-192')), style = [...build.files.keys()].find(path => path.startsWith('style'))
  for (const [path, edit, message] of [
    ['/ui.mjs', { body: 'old' }, /\/ui\.mjs differs/],
    ['/privacy', { body: 'old' }, /\/privacy differs/],
    ['/privacy', { status: 404 }, /HTTP 404/],
    ['/' + icon, { headers: { 'content-type': 'text/html' } }, /wrong type/],
    ['/ui.mjs', { headers: { 'content-type': 'text/html' } }, /wrong type/],
    ['/', { headers: { 'content-security-policy': null } }, /content-security-policy/],
    ['/ui.mjs', { headers: { 'cache-control': 'max-age=14400' } }, /cache-control/],
    ['/' + style, { headers: { 'cache-control': null } }, /cache-control/],
    ['/oauth-return', { status: 302 }, /canceled/],
    ['/oauth-return', { headers: { location: ORIGIN + '/' } }, /canceled/],
    ['/oauth-return', { headers: { 'cache-control': 'public' } }, /privacy headers/],
    ['/oauth/session', { status: 200 }, /refuse GET/],
    ['/oauth/session', { headers: { 'referrer-policy': 'origin' } }, /privacy headers/],
  ]) await assert.rejects(checkSite(ORIGIN, build, pages(build, { [path]: edit }).send), message, path)
})

test('a file missing on the server is noticed, although Pages answers with the first page', async () => {
  const build = checkBuild(join(work, 'dist')), files = new Map(build.files)
  files.delete('ui.mjs')
  await assert.rejects(checkSite(ORIGIN, build, pages({ ...build, files }).send), /\/ui\.mjs differs/)
})

test('a font is compared with its own type', async () => {
  const build = checkBuild(join(work, 'dist')), files = new Map([...build.files, ['font.woff2', Buffer.from('fictional font')]])
  const font = type => async (url, options) => url.endsWith('/font.woff2') ?
    new Response('fictional font', { headers: { ...build.headersFor('/font.woff2'), 'content-type': type } }) : pages(build).send(url, options)
  await checkSite(ORIGIN, { ...build, files }, font('font/woff2'))
  await assert.rejects(checkSite(ORIGIN, { ...build, files }, font('application/octet-stream')), /wrong type/)
})

test('other addresses are checked without the sign-in routes', async () => {
  const build = checkBuild(join(work, 'dist')), local = pages(build), elsewhere = pages(build)
  assert.equal((await checkSite('http://127.0.0.1:47655', build, local.send)).signIn, false)
  assert.ok(!local.seen.some(path => ['/oauth-return', '/release.txt'].includes(path)))
  await checkSite('https://preview.example.invalid', build, elsewhere.send)
  assert.ok(elsewhere.seen.includes('/release.txt') && !elsewhere.seen.includes('/oauth-return'))
})

const bindings = { GOOGLE_CLIENT_ID: { type: 'plain_text', value: client }, GOOGLE_CLIENT_SECRET: { type: 'secret_text' } }
const project = (live = null, change = {}) => ({ name: 'fictional-pages', production_branch: 'main', source: null, domains: ['fictional-pages.pages.dev', 'lookleaf.weopendoers.org'],
  canonical_deployment: live, deployment_configs: { production: { env_vars: bindings }, preview: { env_vars: null } }, ...change })
const deployment = (id, sha) => ({ id, environment: 'production', deployment_trigger: { metadata: { branch: 'main', commit_hash: sha } } })

test('the Pages project must be ready. A first release has nothing before it', () => {
  const ready = change => checkProject(project(null, change), 'fictional-pages', client)
  assert.equal(ready(), null)
  assert.equal(checkProject(project(deployment(first, older)), 'fictional-pages', client).commit, older)
  const env = (production, preview = {}) => ({ deployment_configs: { production: { env_vars: production }, preview: { env_vars: preview } } })
  for (const [change, message] of [
    [{ name: 'other' }, /Pages project/], [{ production_branch: 'next' }, /Pages project/], [{ source: { type: 'github' } }, /Pages project/],
    [{ domains: [] }, /Add the domain/], [{ canonical_deployment: { id: 'unknown' } }, /which deployment/],
    [env(null), /same GOOGLE_CLIENT_ID/], [env({ ...bindings, GOOGLE_CLIENT_ID: { type: 'plain_text', value: '9-x.apps.googleusercontent.com' } }), /same GOOGLE_CLIENT_ID/],
    [env({ ...bindings, GOOGLE_CLIENT_SECRET: { type: 'plain_text', value: 'x' } }), /encrypted secret/],
    [env(bindings, { GOOGLE_CLIENT_SECRET: { type: 'secret_text' } }), /previews/],
  ]) assert.throws(() => ready(change), message)
})

test('a version that cannot read the live data is never released', () => {
  const at = format => ({ execute: (_, args) => { assert.deepEqual(args, ['show', older + ':build.mjs']); return `// Change compatibility before\n  const manifest = { compatibility: ${format}, appVersion }` } })
  const live = { id: first, commit: older }
  checkFormat(null, 1, {})
  checkFormat(live, 2, at(2))
  checkFormat(live, 3, at(2))
  assert.throws(() => checkFormat(live, 1, at(2)), /saves data format 2\. This one reads only up to 1/)
  assert.throws(() => checkFormat({ id: first }, 1, at(1)), /which commit is live/)
  assert.throws(() => checkFormat(live, 1, { execute() { throw Error('unknown') } }), /which commit is live/)
})

function rehearsal(t, options = {}) {
  const directory = copy(t), build = checkBuild(join(directory, 'dist')), calls = [], messages = []
  const env = { ...approved, RUNNER_TEMP: directory, PATH: '/tools', GH_TOKEN: 'fictional-git', CLOUDFLARE_API_TOKEN: 'fictional-pages-token', CLOUDFLARE_ACCOUNT_ID: 'f'.repeat(32), CLOUDFLARE_PROJECT_NAME: 'fictional-pages' }
  let live = options.live === undefined ? deployment(first, older) : options.live, reads = 0
  const site = pages(build, options.site)
  function execute(file, args, config) {
    if (args[0] === 'rev-parse') return (options.head ?? commit) + '\n'
    if (args[0] === 'show') return `{ compatibility: ${options.liveFormat ?? 1}, }`
    if (args[0] === 'cat-file') return readFileSync(join(root, args[2].slice(commit.length + 1)))
    assert.equal(file, join(directory, '.github/deploy/node_modules/.bin/wrangler'))
    calls.push(args)
    assert.deepEqual(readdirSync(config.cwd).sort(), ['functions', 'public'])
    assert.deepEqual(readdirSync(join(config.cwd, 'functions'), { recursive: true }).sort(), ['oauth', 'oauth-return.js', 'oauth/session.js'])
    assert.deepEqual(JSON.parse(readFileSync(join(config.cwd, 'public/_routes.json'))), { version: 1, include: ['/oauth-return', '/oauth/session'], exclude: [] })
    for (const [path, bytes] of build.files) assert.deepEqual(readFileSync(join(config.cwd, 'public', path)), bytes)
    assert.deepEqual(Object.keys(config.env).sort(), ['CI', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'HOME', 'PATH', 'WRANGLER_SEND_METRICS'])
    if (options.uploadFails) throw new Error(env.CLOUDFLARE_API_TOKEN)
    live = options.after ?? deployment(second, commit)
  }
  async function send(url, config) {
    if (url.startsWith('https://api.cloudflare.com/')) {
      assert.equal(config.headers.Authorization, 'Bearer ' + env.CLOUDFLARE_API_TOKEN)
      reads++
      return Response.json({ success: true, result: project(live, options.project) })
    }
    if (url.startsWith('https://api.github.com/')) return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: options.main ?? commit } })
    assert.equal(config.headers, undefined, 'no token goes to the site')
    return site.send(url, config)
  }
  const run = change => publish({ ...env, ...change }, { send, execute, directory, pause: async () => {}, log: text => messages.push(text) })
  return { run, calls, messages, directory, reads: () => reads }
}

test('a release uploads once, then checks the live site, first or later', async t => {
  for (const [live, from, said] of [[null, 'nothing', /^First release/], [deployment(first, older), first, /^Live now: commit c{40}/]]) {
    const { run, calls, messages, directory } = rehearsal(t, { live })
    assert.equal(await run(), second)
    const { version } = JSON.parse(readFileSync(join(root, 'package.json')))
    assert.deepEqual(calls, [['pages', 'deploy', 'public', '--project-name', 'fictional-pages', '--branch', 'main', '--commit-hash', commit,
      '--commit-message', `Lookleaf ${version}, data format ${FORMAT}, after ${from}`]])
    assert.match(messages[0], said)
    assert.match(messages[1], new RegExp('^Released commit ' + commit + '.*→ ' + second))
    assert.deepEqual(readdirSync(directory), ['dist'])
  }
})

test('nothing is uploaded if any check before it fails', async t => {
  for (const [options, env, message] of [
    [{}, { GITHUB_ACTOR: 'other' }, /Only the owner/], [{}, { CLOUDFLARE_API_TOKEN: '' }, /misses a value/], [{}, { CLOUDFLARE_PROJECT_NAME: '../x' }, /misses a value/],
    [{ project: { domains: [] } }, {}, /Add the domain/], [{ liveFormat: 2 }, {}, /lock people out/], [{ live: deployment(first) }, {}, /which commit is live/],
    [{ head: older }, {}, /moved on/], [{ main: older }, {}, /moved on/],
  ]) {
    const { run, calls } = rehearsal(t, options)
    await assert.rejects(run(env), message)
    assert.equal(calls.length, 0)
  }
})

test('a failed upload or live check is told without private details, and never repeated', async t => {
  for (const [options, message] of [
    [{ uploadFails: true }, { message: 'The upload failed or took too long. It may still be live. Look at the deployments in Cloudflare before a new release.' }],
    [{ after: deployment(first, older) }, /approved commit as live/],
    [{ after: { ...deployment(second, commit), environment: 'preview' } }, /approved commit as live/],
    [{ site: { '/sw.js': { body: 'old' } } }, /The upload is done, but the check failed: \/sw\.js differs/],
  ]) {
    const { run, calls } = rehearsal(t, options)
    await assert.rejects(run(), message)
    assert.equal(calls.length, 1)
  }
})

// CI can check out a single commit, but HEAD is always there.
test('the check builds the commit itself, not the files lying around', () => {
  const head = fullCommit('HEAD', { directory: root }), build = buildCommit(head, client, { directory: root })
  assert.deepEqual([head.length, build.clientId], [40, client])
  assert.throws(() => fullCommit('no-such-commit', { directory: root }), /no commit no-such-commit/)
  assert.throws(() => fullCommit('--all', { directory: root }), /no commit/)
})

test('a change runs the browser tests it needs, and all of them when in doubt', () => {
  const specs = readdirSync(join(root, 'browser/tests')).filter(name => name.endsWith('.spec.mjs')).map(name => name.slice(0, -9))
  for (const [screen, names] of Object.entries(SCREENS)) for (const name of names) assert.ok(specs.includes(name), screen + ' names ' + name)
  const named = new Set([...ALWAYS, ...Object.values(SCREENS).flat()])
  assert.deepEqual(specs.filter(name => !named.has(name)), [], 'every browser test belongs to a screen')
  assert.deepEqual(readdirSync(join(root, 'src/screens'), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort(), Object.keys(SCREENS).sort())
  assert.deepEqual(affected(['README.md', 'docs/data.md', 'test/a.test.mjs', '.github/deploy/release.mjs']), [])
  assert.deepEqual(affected(['src/screens/trends/list.mjs', 'docs/data.md']), ['controls', 'demo', 'design', 'shell', 'trends', 'trends-devices'])
  assert.deepEqual(affected(['browser/tests/lock.spec.mjs']), ['lock'])
  for (const path of ['src/ui.mjs', 'src/screens/pictures.mjs', 'src/screens/new/index.mjs', 'build.mjs', 'package.json', 'functions/oauth-return.js', 'browser/tests/helpers.mjs', '.github/workflows/verify.yml']) {
    assert.equal(affected(['src/screens/trends/list.mjs', path]), 'all', path)
  }
  for (const base of [undefined, '', '0'.repeat(40), 'main']) assert.equal(changedSince(base), null)
  assert.equal(changedSince(older, { execute() { throw Error('unknown') } }), null)
})

test('the workflow gives credentials only to the release, after all tests', () => {
  const text = readFileSync(join(root, '.github/workflows/verify.yml'), 'utf8'), [checks, release] = text.split('\n  release:\n')
  assert.ok(!/secrets\.|vars\.|environment:/.test(checks))
  assert.match(release, /needs: \[unit, browser\]/)
  // A failed test, or a part that did not run, stops the release.
  assert.ok(!/continue-on-error|always\(\)|cancelled\(\)|failure\(\)/.test(text))
  assert.ok(!/LOOKLEAF_TEST_FONT/.test(text), 'a release has the fonts of the app')
  assert.deepEqual(text.match(/secrets\.\w+/g), ['secrets.CLOUDFLARE_API_TOKEN'])
  assert.ok(!/GOOGLE_CLIENT_SECRET/.test(text))
  for (const [, action] of text.matchAll(/uses: (\S+)/g)) assert.match(action, /@[0-9a-f]{40}$/)
})

test('the parts of the browser job make up the whole suite', () => {
  const browser = readFileSync(join(root, '.github/workflows/verify.yml'), 'utf8').split('\n  browser:\n')[1].split('\n  release:\n')[0]
  const parts = JSON.parse(/\n        part: (\[.+\])\n/.exec(browser)[1])
  assert.deepEqual(parts, parts.map((_, i) => i + 1))
  assert.ok(!/exclude:|include:/.test(browser))
  assert.match(browser, /PART: \$\{\{ matrix\.part \}\}\/\$\{\{ strategy\.job-total \}\}\n/)
  assert.match(browser, /npm test --prefix browser -- --shard="\$PART" \$FILES\n/)
})

test('only the text font of a test build changes, and never without the setting', t => {
  const folder = mkdtempSync(join(tmpdir(), 'lookleaf-release-test-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(root, 'src'), join(folder, 'src'), { recursive: true })
  for (const file of ['build.mjs', 'package.json']) cpSync(join(root, file), join(folder, file))
  const style = directory => readFileSync(join(directory, 'dist', readdirSync(join(directory, 'dist')).find(name => /^style\..+css$/.test(name))), 'utf8')
  const build = font => execFileSync(process.execPath, ['build.mjs'], { cwd: folder, stdio: 'pipe', env: { PATH: process.env.PATH, GOOGLE_CLIENT_ID: client, LOOKLEAF_TEST_FONT: font } })
  build('Verdana')
  assert.equal(style(folder).replace('--text: "Verdana", ', '--text: '), style(work))
  checkBuild(join(folder, 'dist'))
  assert.throws(() => build('x"; }'), /name of a font/)
  build('')
  assert.equal(style(folder), style(work))
})
