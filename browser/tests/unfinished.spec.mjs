// An unfinished look, started from a day in the calendar, through whatever
// interrupts it: a sign-in that is canceled, and an update of the app.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { startApp, startBench } from '../drive-bench/bench.mjs'
import { createJournal, heading, openSettings, picture, shown, tab, unlock } from './helpers.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
let bench, port
test.beforeEach(async ({}, info) => {
  port = Number(process.env.LOOKLEAF_PORT || 27900) + 200 + info.parallelIndex * 5
  bench = await startBench({ port })
})
test.afterEach(() => bench.close())

const note = page => page.getByLabel('Note')
const drafted = page => expect.poll(() => page.evaluate(() => new Promise(resolve => {
  const open = indexedDB.open('lookleaf-vault')
  open.onsuccess = () => {
    const keys = open.result.transaction('state').objectStore('state').getAllKeys()
    keys.onsuccess = () => { open.result.close(); resolve(keys.result.includes('draft/look')) }
  }
}))).toBe(true)
// The first of last month, which is never in the future. Returns the date.
async function fromCalendar(page, url) {
  await createJournal(page, url)
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()
  const day = page.locator('[data-date$="-01"]').first(), date = await day.getAttribute('data-date')
  await day.click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(page.getByAltText('The photo you chose')).toBeVisible()
  await note(page).fill('Half a note')
  await drafted(page)
  return date
}
async function isBack(page, date) {
  await expect(note(page)).toHaveValue('Half a note')
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(date)
  await shown(page.getByAltText('The photo you chose'))
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByText('Half a note')).toBeVisible()
}

test('unfinished work survives a canceled Google sign-in in another tab, and a question in the same one', async ({ page, context }) => {
  const date = await fromCalendar(page, bench.app)
  // Leaving this look asks first, and staying keeps it.
  await openSettings(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Keep editing' }).click()
  await expect(note(page)).toHaveValue('Half a note')
  const other = await context.newPage()
  await other.goto(bench.app)
  await unlock(other)
  await tab(other, 'Chat').click()
  await other.getByLabel('Your question').fill('Half a question')
  await cancelSignIn(other)
  await unlock(other)
  await tab(other, 'Chat').click()
  await expect(other.getByLabel('Your question')).toHaveValue('Half a question')
  await other.close()
  await isBack(page, date)
})
async function cancelSignIn(page) {
  await openSettings(page)
  await page.getByRole('button', { name: /Google Drive/ }).click()
  await page.getByRole('button', { name: 'Connect Google Drive' }).click()
  await page.getByRole('button', { name: /Robin Vale/ }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Google sign-in did not finish')).toBeVisible()
}

test('a look for a calendar day survives an update of the app', async ({ page }) => {
  test.slow()
  const next = await mkdtemp(join(tmpdir(), 'lookleaf-next-')), google = bench.google, googleOrigin = new URL(bench.drive).origin
  for (const name of ['src', 'functions', 'build.mjs', 'server.mjs', 'package.json']) await cp(join(root, name), join(next, name), { recursive: true })
  const notes = join(next, 'src/app/version.mjs')
  await writeFile(notes, (await readFile(notes, 'utf8')).replace("'First version:", "'Fictional next version:"))
  let app = await startApp({ port: port + 3, google, googleOrigin })
  try {
    const date = await fromCalendar(page, app.origin)
    await page.evaluate(() => navigator.serviceWorker.ready)
    await app.close()
    app = await startApp({ port: port + 3, google, googleOrigin, source: next })
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update() })
    await expect(page.getByText('An update is ready.')).toBeVisible({ timeout: 30_000 })
    const loaded = page.waitForEvent('load')
    await page.getByRole('button', { name: 'Update now' }).click()
    await loaded
    // The pass for a refresh opens the journal again, or the password does.
    await expect(heading(page, 'Unlock your journal').or(note(page))).toBeVisible()
    if (!await note(page).isVisible()) await unlock(page)
    await isBack(page, date)
    await openSettings(page, /Version and updates/)
    await page.getByText('What’s new').click()
    await expect(page.getByText('Fictional next version')).toBeVisible()
  } finally {
    await app.close().catch(() => {})
    await rm(next, { recursive: true, force: true })
  }
})
