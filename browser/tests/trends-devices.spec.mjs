import { expect, test } from '@playwright/test'
import { startBench } from '../drive-bench/bench.mjs'
import { addLook, heading, openSettings, PASSWORD } from './helpers.mjs'
import { KEY, mock, openTrend, openTrends, rated } from './trends-helpers.mjs'

// The bench builds without OpenAI's address in its security policy. Only here,
// the policy is off so that the mock can answer.
test.use({ bypassCSP: true })
test.setTimeout(120_000) // Two journals and four syncs, slow on a busy computer.
let bench
test.beforeEach(async ({}, info) => { bench = await startBench({ port: Number(process.env.LOOKLEAF_PORT || 27900) + 40 + info.parallelIndex * 3 }) })
test.afterEach(() => bench.close())

const synced = page => expect(page.getByRole('button', { name: 'Synced', exact: true })).toBeVisible()
async function connect(page, { first }) {
  await page.goto(bench.app)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await page.getByRole('button', { name: /Robin Vale/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  if (first) await page.getByRole('button', { name: 'No', exact: true }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  if (first) {
    await page.getByLabel('Repeat password').fill(PASSWORD)
    await page.getByRole('button', { name: 'Create journal' }).click()
  } else await page.getByRole('button', { name: 'Open journal' }).click()
  await synced(page)
}
const syncNow = async page => {
  await openSettings(page, /Google Drive/)
  await page.getByRole('button', { name: /Sync now|Try now|Try again/ }).click()
  await synced(page)
}
// A key of this device's own, saved next to the open app as another tab would.
const addKey = page => page.evaluate(async ({ PASSWORD, KEY }) => {
  const [{ unlock }, { createStore }, { saveKey }] = await Promise.all(['./vault/vault.mjs', './journal/store.mjs', './journal/keys.mjs'].map(path => import(path)))
  const vault = await unlock(PASSWORD), store = createStore(vault)
  await saveKey({ vault, store }, KEY, { remember: true })
  vault.close()
}, { PASSWORD, KEY })
async function rateAll(page) {
  await openTrend(page)
  await page.getByRole('button', { name: 'Rate 2 looks' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('2 looks rated.')).toBeVisible()
}

test('two devices rate the same looks: both agree, and a correction by hand wins', async ({ page, browser }) => {
  await connect(page, { first: true })
  await addLook(page)
  await addLook(page, { date: '2026-05-02' })
  await openTrends(page)
  await page.getByRole('button', { name: /^Formality/ }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(heading(page, 'Formality')).toBeVisible()
  await syncNow(page)
  const context = await browser.newContext({ bypassCSP: true }), other = await context.newPage()
  await connect(other, { first: false })
  await openTrend(other)
  await expect(other.getByRole('button', { name: 'Rate 2 looks' })).toBeVisible()

  // Neither hears of the other while both rate.
  await page.route('**/drive/v3/**', route => route.abort())
  await mock(page, () => rated(1))
  await mock(other, () => rated(4))
  await addKey(page)
  await addKey(other)
  await rateAll(page)
  await page.getByRole('button', { name: 'Change rating, look from May 1, 2026' }).click()
  await page.getByRole('button', { name: '5 of 5' }).click()
  await expect(page.getByText('Set by you').first()).toBeVisible()
  await rateAll(other) // Later, and still only an estimate.
  await syncNow(other)
  await page.unroute('**/drive/v3/**')
  await syncNow(page)
  await syncNow(other)
  for (const device of [page, other]) {
    await openTrend(device)
    await expect(device.locator('.trend-words').nth(0)).toHaveText('4 of 5May 2, 2026AI estimate')
    await expect(device.locator('.trend-words').nth(1)).toHaveText('5 of 5May 1, 2026')
    await expect(device.getByRole('radio', { name: 'May 1, 2026: 5 of 5, black tie. Set by you' })).toBeVisible()
  }
  await context.close()
})
