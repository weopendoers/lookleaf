// Which browser tests a change needs. One screen folder needs its own tests.
// Anything shared, new or unclear needs all of them, and so does every release.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

export const ALWAYS = ['shell', 'design', 'controls', 'demo']
export const SCREENS = {
  capture: ['capture', 'calendar', 'pictures-design', 'drafts', 'unfinished', 'looks', 'home-screen'],
  chat: ['chat', 'chat-covers', 'chat-first-time', 'chat-pictures', 'chat-promises', 'picture-photo', 'pictures-design', 'pictures', 'about-me', 'drafts', 'unfinished', 'looks-pick'],
  journal: ['journal', 'calendar', 'looks', 'looks-pick', 'drafts', 'unfinished', 'sync'],
  settings: ['settings', 'themes', 'start', 'about-me', 'device-unlock', 'drafts', 'home-screen', 'journal', 'lock', 'sync', 'sync-settings', 'unfinished'],
  trends: ['trends', 'trends-devices'],
}
// Not in the app and not used by its browser tests.
const ELSEWHERE = /^(docs|test|scripts|\.github\/deploy)\/|^[^/]+\.md$|^\.gitignore$/

// Returns 'all' or a list of test names, which is empty if none is needed.
export function affected(paths) {
  const names = new Set()
  for (const path of paths) {
    if (ELSEWHERE.test(path)) continue
    const own = /^browser\/tests\/([\w-]+)\.spec\.mjs$/.exec(path)?.[1], screen = /^src\/screens\/([\w-]+)\//.exec(path)?.[1]
    if (!own && !Object.hasOwn(SCREENS, screen ?? '')) return 'all'
    for (const name of own ? [own] : [...ALWAYS, ...SCREENS[screen]]) names.add(name)
  }
  return [...names].sort()
}

export function changedSince(base, { execute = execFileSync } = {}) {
  if (!/^[0-9a-f]{40}$/.test(base ?? '') || /^0+$/.test(base)) return null
  try {
    // Without rename detection a moved file counts at both places. A deleted
    // test is left out, because there is nothing to run.
    const list = filter => execute('git', ['diff', '--name-only', '--no-renames', '-z', '--diff-filter=' + filter, base + '...HEAD'], { encoding: 'utf8', stdio: 'pipe' }).split('\0').filter(Boolean)
    return [...list('d'), ...list('D').filter(path => !/^browser\/tests\/[\w-]+\.spec\.mjs$/.test(path))]
  } catch { return null }
}

if (import.meta.main) {
  const paths = changedSince(process.env.BASE), result = paths ? affected(paths) : 'all'
  const files = result === 'all' ? '' : result.map(name => 'tests/' + name + '.spec.mjs').join(' ')
  console.log('Browser tests: ' + (result === 'all' ? 'all' : files || 'none needed'))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${result === 'all' || result.length > 0}\nfiles=${files}\n`)
}
