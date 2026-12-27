import { expect, test } from '@playwright/test'
import { startBench } from '../drive-bench/bench.mjs'
import { PASSWORD, addLook, fits, fromMore, lookAction, openSettings, showList, tab } from './helpers.mjs'

// Every test has its own simulated Google. OpenAI cannot be reached from it.
const KEY = 'sk-fictional-not-a-real-key-000000001'
let bench, drive
test.describe.configure({ timeout: 120_000 }) // Up to three devices sign in.
test.beforeEach(async ({}, info) => {
  bench = await startBench({ port: Number(process.env.LOOKLEAF_PORT || 27900) + 40 + info.parallelIndex * 3 })
  drive = bench.google.drives.get('robin.vale@example.com')
})
test.afterEach(() => bench.close())

const live = role => [...drive.files.values()].filter(file => file.appProperties?.lookleaf === role && !drive.trashed(file))
const synced = page => expect(page.getByRole('button', { name: 'Synced', exact: true })).toBeVisible()
async function allow(page) {
  await page.getByRole('button', { name: /Robin Vale/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
}
async function first(page) {
  await page.goto(bench.app)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await allow(page)
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create journal' }).click()
  await synced(page)
}
async function next(browser) {
  const page = await (await browser.newContext()).newPage()
  await page.goto(bench.app)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await allow(page)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Open journal' }).click()
  await synced(page)
  return page
}
// Do something that changes the journal and wait until Drive has it.
async function send(page, change) {
  const before = live('journal-file').map(file => file.id)
  await change()
  await expect.poll(() => live('journal-file').some(file => !before.includes(file.id)), { timeout: 15_000 }).toBe(true)
  await synced(page)
}
async function fetchNews(page) {
  await openSettings(page, /Google Drive/)
  await page.getByRole('button', { name: /Sync now|Try now/ }).click()
  await synced(page)
}

test('a synced key works on another device, and its removal reaches one that was offline', async ({ page, browser }) => {
  await first(page)
  const other = await next(browser)
  await openSettings(page, /OpenAI key/)
  await expect(page.getByLabel('Sync to my other devices')).not.toBeChecked()
  await page.getByLabel('OpenAI key').fill(KEY)
  await page.getByRole('button', { name: 'Check and save' }).click()
  await page.getByRole('button', { name: 'Save without checking' }).click()
  await expect(page.getByLabel('Remember on this device')).toBeChecked()
  await expect(page.getByText('Your key ends in 0001')).toBeVisible()
  await fits(page)
  await send(page, () => page.getByLabel('Sync to my other devices').check())
  await expect(page.getByLabel('Remember on this device')).toBeDisabled()
  await fetchNews(other)
  await openSettings(other, /OpenAI key/)
  await expect(other.getByText('Your key ends in 0001.')).toBeVisible()
  await expect(other.getByLabel('Sync to my other devices')).toBeChecked()
  await other.reload()
  await expect(other.getByText('Your key ends in 0001')).toBeVisible()

  // Offline, that device keeps a copy of its own.
  await other.context().setOffline(true)
  await other.getByLabel('Sync to my other devices').uncheck()
  await expect(other.getByRole('dialog')).toContainText('your other devices keep the key until sync works again')
  await other.getByRole('button', { name: 'Cancel' }).click()
  await expect(other.getByLabel('Sync to my other devices')).toBeChecked()
  await expect(other.getByLabel('Sync to my other devices')).toBeFocused()
  await send(page, async () => {
    await fromMore(page, 'Remove key')
    await expect(page.getByRole('dialog')).toContainText('from your other devices when they next sync')
    await page.getByRole('dialog').getByRole('button', { name: 'Remove key' }).click()
  })
  await expect(other.getByText('Your key ends in 0001')).toBeVisible()
  await other.context().setOffline(false)
  await expect(other.getByLabel('OpenAI key')).toBeVisible({ timeout: 15_000 })
  await expect(other.locator('#toast')).toHaveText('Your key was removed on another device.')
  await expect(other.getByText('Your key ends in 0001')).toBeHidden()
  for (const file of drive.files.values()) expect(Boolean(file.bytes?.includes('sk-fictional'))).toBe(false)
})

test('removing a synced key says that other devices keep it while sync is off or paused', async ({ page }) => {
  await first(page)
  const dialog = page.getByRole('dialog'), later = page.getByText('Your other devices still have the old key.')
  const add = async () => {
    await openSettings(page, /OpenAI key/)
    await page.getByLabel('OpenAI key').fill(KEY)
    await page.getByLabel('Sync to my other devices').check()
    await page.getByRole('button', { name: 'Check and save' }).click()
    await page.getByRole('button', { name: 'Save without checking' }).click()
    await expect(page.getByText('Your key ends in 0001')).toBeVisible()
    await synced(page)
  }
  await add()
  // Paused, because the device is offline.
  await page.context().setOffline(true)
  await page.getByLabel('Sync to my other devices').uncheck()
  await expect(dialog).toContainText('Sync is paused on this device, so your other devices keep the key until sync works again.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await fromMore(page, 'Remove key')
  await expect(dialog).toContainText('Sync is paused on this device')
  await expect(dialog).not.toContainText('when they next sync')
  await dialog.getByRole('button', { name: 'Remove key' }).click()
  await expect(later).toBeVisible()
  await expect(page.getByRole('link', { name: 'delete it at OpenAI' })).toHaveAttribute('href', 'https://platform.openai.com/api-keys')
  await fits(page)
  await page.context().setOffline(false)
  await expect(later).toBeHidden({ timeout: 15_000 })
  // Off.
  await add()
  await openSettings(page, /Google Drive/)
  await page.getByRole('button', { name: 'Turn off sync' }).click()
  await dialog.getByRole('button', { name: 'Turn off sync' }).click()
  await openSettings(page, /OpenAI key/)
  await fromMore(page, 'Remove key')
  await expect(dialog).toContainText('Sync is off on this device, so your other devices keep the key until you turn it on again here.')
  await expect(dialog).toContainText('delete the key at OpenAI')
  await dialog.getByRole('button', { name: 'Remove key' }).click()
  await expect(later).toBeVisible()
  await expect(page.locator('#toast')).toHaveText('The key was removed from this device.')
})

test('About Me and settings reach a third device, and two texts written at once both stay', async ({ page, browser }) => {
  await first(page)
  const [second, third] = [await next(browser), await next(browser)]
  await openSettings(third, /About Me/)
  await openSettings(page, /About Me/)
  await openSettings(second, /About Me/)
  await second.context().setOffline(true)
  await second.getByLabel('About you').fill('Written offline')
  await expect(second.getByText('Saved.')).toBeVisible()
  await send(page, () => page.getByLabel('About you').fill('Written at home'))
  await second.context().setOffline(false)
  await expect(second.getByLabel('About you')).toHaveValue(/Written at home[^]*Written offline|Written offline[^]*Written at home/, { timeout: 15_000 })
  await synced(second)
  await fetchNews(page)
  await openSettings(page)
  await send(page, async () => { await page.getByLabel('Conversations to keep').fill('33'); await page.getByLabel('Conversations to keep').press('Tab') })
  await fetchNews(third)
  await openSettings(third, /About Me/)
  await expect(third.getByLabel('About you')).toHaveValue(/Written offline/)
  await openSettings(third)
  await expect(third.getByLabel('Conversations to keep')).toHaveValue('33')
})

test('a photo goes to the Drive Trash if the person chose that, also from a device that returns late', async ({ page, browser }) => {
  await first(page)
  await showList(page)
  await addLook(page, { note: 'Fictional look' })
  await expect.poll(() => live('photo').length, { timeout: 15_000 }).toBe(1)
  await synced(page)
  const other = await next(browser)
  await showList(other)
  await expect(other.getByText('Fictional look')).toBeVisible()
  await other.context().setOffline(true)
  await openSettings(page, /Photos in Drive/)
  await expect(page.getByLabel('Delete its photo for good')).toBeChecked()
  await send(page, () => page.getByLabel('Move its photo to Drive Trash').check())
  await fits(page)
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: /Fictional look/ }).click()
  await lookAction(page, 'Delete')
  await page.getByRole('button', { name: 'Delete look' }).click()
  await expect.poll(() => live('photo').length, { timeout: 15_000 }).toBe(0)
  await tab(other, 'Journal').click()
  await expect(other.getByText('Fictional look')).toBeVisible()
  await other.context().setOffline(false)
  await expect(other.getByText('No looks yet.')).toBeVisible({ timeout: 15_000 })
  await synced(other)
  expect([...drive.files.values()].filter(file => file.appProperties?.lookleaf === 'photo').map(file => drive.trashed(file))).toEqual([true])
})
