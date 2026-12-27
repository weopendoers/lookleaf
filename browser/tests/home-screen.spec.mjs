// Chrome with the names that Safari uses. Safari itself is not tested here.
import { expect, test } from '@playwright/test'
import { addLook, createJournal, fits, openSettings, tab } from './helpers.mjs'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const advice = page => page.getByText('First, add Lookleaf to your Home Screen')
const start = page => page.getByRole('button', { name: 'Start your journal' })
const sevenDays = page => page.getByText('or 7 days away')
const reminder = page => page.getByText(/^Clearing browser data .*delete/)
async function threeLooks(page) {
  await createJournal(page)
  for (const note of ['One', 'Two', 'Three']) await addLook(page, { note })
  await tab(page, 'Journal').click()
  await expect(reminder(page)).toBeVisible()
}

test.describe('Safari on an iPhone', () => {
  test.use({ userAgent: IPHONE })
  test('advises the Home Screen before there is a journal, and warns about 7 days after', async ({ page }) => {
    await page.goto('/')
    await start(page).click()
    await expect(advice(page)).toBeVisible()
    await fits(page)
    await threeLooks(page)
    await expect(sevenDays(page)).toBeVisible()
    await fits(page)
    await openSettings(page, /Install the app/)
    await expect(page.getByText('The Home Screen app starts empty')).toBeVisible()
  })
  test('says nothing of this in the app on the Home Screen', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await expect(advice(page)).toHaveCount(0)
    await threeLooks(page)
    await expect(sevenDays(page)).toHaveCount(0)
  })
})
test.describe('Safari on a Mac', () => {
  test.use({ userAgent: MAC, hasTouch: false })
  test('has no Home Screen, but also deletes unused data', async ({ page }) => {
    await page.goto('/')
    await expect(start(page)).toBeVisible()
    await expect(advice(page)).toHaveCount(0)
    await threeLooks(page)
    await expect(sevenDays(page)).toBeVisible()
  })
})
test('other browsers get neither', async ({ page }) => {
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  await expect(advice(page)).toHaveCount(0)
  await threeLooks(page)
  await expect(sevenDays(page)).toHaveCount(0)
})
