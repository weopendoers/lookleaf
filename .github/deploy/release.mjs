// Publishes one approved commit to Cloudflare Pages and checks the result.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { ORIGIN, buildCommit, check, checkBuild, checkSite, fullCommit, requireClient } from './check.mjs'

const REPOSITORY = 'weopendoers/lookleaf'
const MAIN = 'refs/heads/main'
const OWNER = 'jaaack-wang', OWNER_ID = '74220936'
const ROUTES = ['/oauth-return', '/oauth/session']
const ATTEMPTS = 6
const isCommit = value => /^[0-9a-f]{40}$/.test(value ?? '')

export function checkApproval(env) {
  check(env.GITHUB_REPOSITORY === REPOSITORY && env.GITHUB_REF === MAIN && env.GITHUB_EVENT_NAME === 'workflow_dispatch', 'A release starts by hand on main.')
  check(env.GITHUB_ACTOR === OWNER && env.GITHUB_ACTOR_ID === OWNER_ID && env.TRIGGERING_ACTOR === OWNER, 'Only the owner can start a release.')
  check(env.GITHUB_RUN_ATTEMPT === '1', 'Start a new release instead of running this one again.')
  check(isCommit(env.APPROVED_SHA) && env.APPROVED_SHA === env.GITHUB_SHA, 'Enter the full commit SHA that main has now.')
  return env.APPROVED_SHA
}

// The project must be ready for this build. Only the kind of the secret is
// looked at. Cloudflare does not hand out its value.
export function checkProject(project, name, clientId) {
  check(project?.name === name && project.production_branch === 'main' && project.source == null, 'Expected the Pages project ' + name + ' with direct upload and the production branch main.')
  check(project.domains?.includes(new URL(ORIGIN).hostname), 'Add the domain ' + new URL(ORIGIN).hostname + ' to the Pages project first.')
  const { production, preview } = project.deployment_configs ?? {}, bindings = production?.env_vars ?? {}
  check(bindings.GOOGLE_CLIENT_ID?.type === 'plain_text' && bindings.GOOGLE_CLIENT_ID.value === clientId, 'Pages and the build need the same GOOGLE_CLIENT_ID.')
  check(bindings.GOOGLE_CLIENT_SECRET?.type === 'secret_text', 'Pages needs GOOGLE_CLIENT_SECRET as an encrypted secret.')
  check(!Object.keys(preview?.env_vars ?? {}).some(key => key.startsWith('GOOGLE_CLIENT_')), 'Keep the Google values out of Pages previews.')
  const live = project.canonical_deployment
  if (live == null) return null // Nothing was ever published.
  check(/^[0-9a-f-]{36}$/i.test(live.id), 'Cloudflare does not say which deployment is live.')
  const { branch, commit_hash: commit } = live.deployment_trigger?.metadata ?? {}
  return { id: live.id, environment: live.environment, branch, commit }
}

// A device never goes back to an app that cannot read its data, so neither may
// a release. A lower number would lock people out of their journal.
export function checkFormat(live, format, { directory, execute }) {
  if (!live) return
  let before
  if (isCommit(live.commit)) {
    try { before = Number(/^.*\bcompatibility: (\d+)\b/m.exec(execute('git', ['show', live.commit + ':build.mjs'], { cwd: directory, encoding: 'utf8', stdio: 'pipe' }))?.[1]) } catch { /* Said below. */ }
  }
  check(before > 0, 'Cannot tell which commit is live, so not whether this version can read its data. See docs/release.md.')
  check(format >= before, `The live version saves data format ${before}. This one reads only up to ${format} and would lock people out of their journal.`)
}

// Everything Wrangler gets, in a folder of its own. The code of the sign-in
// routes comes straight from the commit, never from the working tree.
export function stage(folder, build, commit, { directory, execute }) {
  const write = (path, bytes) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes, { flag: 'wx' })
  }
  for (const [path, bytes] of build.files) write(join(folder, 'public', path), bytes)
  write(join(folder, 'public/_routes.json'), JSON.stringify({ version: 1, include: ROUTES, exclude: [] }))
  for (const route of ROUTES) {
    const path = 'functions' + route + '.js'
    let bytes
    try { bytes = execute('git', ['cat-file', 'blob', commit + ':' + path], { cwd: directory, stdio: 'pipe' }) }
    catch { throw new Error('The commit has no ' + path + '.') }
    write(join(folder, path), bytes)
  }
}

const uploadArguments = (project, commit, build, live) => ['pages', 'deploy', 'public', '--project-name', project, '--branch', 'main', '--commit-hash', commit,
  '--commit-message', `Lookleaf ${build.appVersion}, data format ${build.format}, after ${live?.id ?? 'nothing'}`]

async function readJson(send, url, headers, label) {
  let response
  try { response = await send(url, { headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000) }) }
  catch { throw new Error('No answer from ' + label + '.') }
  check(response.ok, label + ' answered with HTTP ' + response.status + '.')
  try { return await response.json() } catch { throw new Error(label + ' gave an unexpected answer.') }
}

export async function publish(env, { send = fetch, execute = execFileSync, pause = delay, directory = process.cwd(), log = console.log } = {}) {
  const commit = checkApproval(env)
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_PROJECT_NAME: name, GH_TOKEN: gitToken, RUNNER_TEMP: temporary } = env
  check(/^[0-9a-f]{32}$/.test(account ?? '') && /^[a-z0-9][a-z0-9-]{0,57}$/.test(name ?? '') && token && gitToken && temporary, 'The production environment misses a value. See docs/release.md.')
  const build = checkBuild(resolve(directory, 'dist'))
  requireClient(build)
  const read = async () => {
    const answer = await readJson(send, `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${name}`, { Authorization: 'Bearer ' + token }, 'Cloudflare')
    check(answer?.success === true && answer.result, 'Cloudflare gave no details of the project.')
    return checkProject(answer.result, name, build.clientId)
  }
  const before = await read()
  checkFormat(before, build.format, { directory, execute })
  log(before ? `Live now: commit ${before.commit}, deployment ${before.id}.` : 'First release. Nothing is live yet.')

  const folder = mkdtempSync(join(temporary, 'lookleaf-pages-'))
  try {
    stage(folder, build, commit, { directory, execute })
    // The last look before the upload.
    const head = execute('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    const main = await readJson(send, `https://api.github.com/repos/${REPOSITORY}/git/ref/heads/main`, { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + gitToken }, 'GitHub')
    check(head === commit && main?.ref === MAIN && main.object?.type === 'commit' && main.object.sha === commit, 'main has moved on from the approved commit.')
    try {
      execute(resolve(directory, '.github/deploy/node_modules/.bin/wrangler'), uploadArguments(name, commit, build, before), { cwd: folder, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
        env: { PATH: env.PATH, HOME: folder, CI: 'true', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } })
    } catch { throw new Error('The upload failed or took too long. It may still be live. Look at the deployments in Cloudflare before a new release.') }
  } finally { rmSync(folder, { recursive: true, force: true }) }

  for (let attempt = 1; ; attempt++) {
    try {
      const now = await read()
      check(now && now.id !== before?.id && now.environment === 'production' && now.branch === 'main' && now.commit === commit, 'Cloudflare does not show the approved commit as live.')
      const { count } = await checkSite(ORIGIN, build, send)
      log(`Released commit ${commit}: version ${build.appVersion}, data format ${build.format}, ${count} files, checksums sha256:${build.digest}. Deployment ${before?.id ?? 'none'} → ${now.id}.`)
      return now.id
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error('The upload is done, but the check failed: ' + error.message)
      await pause(attempt * 5000)
    }
  }
}

// The same folder for an upload by hand. Nothing is sent.
function prepare([folder, name = 'HEAD'], env, { directory = process.cwd(), execute = execFileSync, log = console.log } = {}) {
  check(folder, 'Give a new folder, and then the commit.')
  const commit = fullCommit(name), build = buildCommit(commit, env.GOOGLE_CLIENT_ID)
  requireClient(build)
  mkdirSync(resolve(folder))
  stage(resolve(folder), build, commit, { directory, execute })
  const values = uploadArguments('PROJECT', commit, build, null).map(value => value.includes(' ') ? JSON.stringify(value) : value)
  log(`Ready in ${resolve(folder)}. In that folder, run:\nwrangler ${values.join(' ')}`)
}

if (import.meta.main) {
  const [task, ...rest] = process.argv.slice(2)
  try {
    if (task === 'approve') checkApproval(process.env)
    else if (task === 'publish') await publish(process.env)
    else if (task === 'prepare') prepare(rest, process.env)
    else throw new Error('Expected approve, publish or prepare.')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
