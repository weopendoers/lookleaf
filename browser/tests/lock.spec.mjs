import { expect, test } from '@playwright/test'
import { createJournal, fits, heading, openSettings, tab, unlock } from './helpers.mjs'

const minutes = page => page.getByLabel('Lock after'), onOff = page => page.getByLabel('Lock automatically')
const locked = page => expect(heading(page, 'Unlock your journal')).toBeVisible()
const saved = page => expect(page.locator('#toast')).toHaveText('Saved.')
async function start(page) {
  await page.clock.install()
  await createJournal(page)
  await openSettings(page)
}

test('a typed time counts at once and after a lock and a restart', async ({ page, context }) => {
  await start(page)
  await expect(onOff(page)).toBeChecked()
  await expect(minutes(page)).toHaveValue('2')
  await expect(minutes(page)).toHaveAttribute('inputmode', 'numeric')
  await minutes(page).fill('7')
  await minutes(page).press('Tab')
  await saved(page)
  await page.clock.fastForward(6 * 60_000)
  await expect(minutes(page)).toBeVisible()
  await page.clock.fastForward(70_000)
  await locked(page)
  await page.close()
  const next = await context.newPage()
  await next.clock.install()
  await next.goto('/')
  await unlock(next)
  await openSettings(next)
  await expect(minutes(next)).toHaveValue('7')
  await next.clock.fastForward(8 * 60_000)
  await locked(next)
})

test('something that is no time is explained, stays as typed and changes nothing', async ({ page }) => {
  await start(page)
  await minutes(page).fill('3')
  await minutes(page).press('Enter')
  await saved(page)
  for (const text of ['', '0', '1441', '1.5', '-4', 'ten']) {
    await minutes(page).fill(text)
    await minutes(page).press('Tab')
    await expect(page.getByRole('alert')).toHaveText('Type a whole number from 1 to 1440.')
    await expect(minutes(page)).toHaveValue(text)
    await expect(minutes(page)).toHaveAttribute('aria-invalid', 'true')
  }
  await fits(page)
  await page.clock.fastForward(190_000)
  await locked(page)
  await unlock(page)
  await expect(minutes(page)).toHaveValue('3')
  for (const text of ['1440', '1']) {
    await minutes(page).fill(text)
    await minutes(page).press('Tab')
    await expect(page.getByRole('alert')).toBeHidden()
    await saved(page)
  }
})

test('turned off, only the button, or closing the page, locks the journal', async ({ page, context }) => {
  await start(page)
  await minutes(page).fill('5')
  await minutes(page).press('Tab')
  await saved(page)
  await onOff(page).uncheck()
  await expect(minutes(page)).toBeHidden()
  await expect(page.getByText('Anyone who picks up this device can then open your journal.')).toBeVisible()
  await fits(page)
  await page.clock.fastForward(30 * 3_600_000)
  await expect(onOff(page)).toBeVisible()
  // After more than a day, another tab still sees that this one is in use.
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lookleaf-reload')
    open.onsuccess = () => { const rows = open.result.transaction('sessions').objectStore('sessions').getAll(); rows.onsuccess = () => { open.result.close(); resolve(rows.result.length === 1 && Date.now() - rows.result[0].at < 7_200_000) } }
  }))).toBe(true)
  const other = await context.newPage()
  await other.goto('/')
  await locked(other)
  await other.close()
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await locked(page)
  await unlock(page)
  await openSettings(page)
  // The number was kept.
  await onOff(page).check()
  await expect(minutes(page)).toHaveValue('5')
  await expect.poll(async () => { await page.clock.fastForward(60_000); return heading(page, 'Unlock your journal').isVisible() }).toBe(true)
})

// Without the simulated clock, which starts again on a refresh.
test('turned off, a refresh keeps the journal open and a new page asks for the password', async ({ page, context }) => {
  await createJournal(page)
  await openSettings(page)
  await onOff(page).uncheck()
  await expect(minutes(page)).toBeHidden()
  await page.reload()
  await expect(onOff(page)).not.toBeChecked()
  // The same address again is no refresh for the browser.
  await page.goto('/')
  await locked(page)
  await page.getByRole('link', { name: 'Privacy' }).click()
  await expect(page.getByText('A refresh keeps it open.')).toContainText('locks when you close the page or open its address again')
  await page.close()
  const next = await context.newPage()
  await next.goto('/')
  await locked(next)
})

test('a change made while another tab is unlocking arrives there too', async ({ page, context }) => {
  await createJournal(page)
  await openSettings(page)
  const other = await context.newPage()
  await other.goto('/')
  await locked(other)
  // Checking the password takes as long as the other tab needs to save.
  await other.evaluate(() => {
    const { deriveKey, deriveBits } = SubtleCrypto.prototype
    for (const [name, real] of Object.entries({ deriveKey, deriveBits })) SubtleCrypto.prototype[name] = async function (...input) {
      globalThis.checking = true
      await new Promise(resolve => { globalThis.finish = resolve })
      return real.apply(this, input)
    }
  })
  await unlock(other)
  await expect.poll(() => other.evaluate(() => globalThis.checking)).toBe(true)
  await minutes(page).fill('9')
  await minutes(page).press('Tab')
  await saved(page)
  await other.evaluate(() => globalThis.finish())
  await openSettings(other)
  await expect(minutes(other)).toHaveValue('9')
})

test('a change in one tab counts in the other', async ({ page, context }) => {
  await start(page)
  const other = await context.newPage()
  await other.clock.install()
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Journal').click()
  await onOff(page).uncheck()
  await expect(minutes(page)).toBeHidden()
  await openSettings(other)
  await expect(onOff(other)).not.toBeChecked()
  await other.clock.fastForward(60 * 60_000)
  await expect(onOff(other)).toBeVisible()
  await onOff(page).check()
  // The other tab was unused for longer than that, so it locks now.
  await locked(other)
  await unlock(other)
  await openSettings(other)
  await minutes(page).fill('9')
  await minutes(page).press('Tab')
  await expect(minutes(other)).toHaveValue('9')
  // Something half typed is not replaced.
  await minutes(other).fill('12')
  await minutes(page).fill('10')
  await minutes(page).press('Tab')
  await saved(page)
  await other.waitForTimeout(300)
  await expect(minutes(other)).toHaveValue('12')
})

test('opens where it was after a short lock, and in Chat after a long one or a new start', async ({ page }) => {
  await start(page)
  const chat = heading(page, 'What are you wearing today?')
  await page.clock.fastForward(3 * 60_000)
  await locked(page)
  await unlock(page)
  await expect(heading(page, 'Settings')).toBeVisible()
  // Lock now is how someone leaves, also soon after an automatic lock.
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await locked(page)
  await unlock(page)
  await expect(chat).toBeVisible()
  await openSettings(page)
  await page.clock.fastForward(3 * 60_000)
  await locked(page)
  await page.clock.fastForward(2 * 3_600_000)
  await unlock(page)
  await expect(chat).toBeVisible()
  // A phone that slept overnight locks only when it wakes up.
  await openSettings(page)
  await page.clock.fastForward(10 * 3_600_000)
  await locked(page)
  await unlock(page)
  await expect(chat).toBeVisible()
  // A new start, although the browser remembers the page from before.
  await openSettings(page)
  await page.clock.fastForward(3 * 60_000)
  await locked(page)
  await page.reload()
  await unlock(page)
  await expect(chat).toBeVisible()
})

test('important facts are as large and dark as other text', async ({ page }) => {
  await createJournal(page)
  const plain = text => expect.poll(() => page.getByText(text).evaluate(node => {
    const own = getComputedStyle(node), body = getComputedStyle(document.body)
    return own.color === body.color && own.fontSize === body.fontSize
  })).toBe(true)
  await openSettings(page)
  await onOff(page).uncheck()
  await plain('Anyone who picks up this device')
  await openSettings(page, /Change password/)
  await plain('Nobody can reset it. Write it down.')
  await plain('Old backups keep the old one.')
  await openSettings(page, /Back up/)
  await plain('Keep it somewhere other than this device.')
  await page.getByText('Good to know').click()
  await plain('It needs the password you have today')
  await fits(page)
})
