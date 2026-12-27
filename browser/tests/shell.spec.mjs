import { expect, test } from '@playwright/test'
import { PASSWORD, addLook, createJournal, fits, heading, lookAction, openSettings, tab, unfold, unlock } from './helpers.mjs'

const isFocused = locator => expect.poll(() => locator.evaluate(node => node === document.activeElement)).toBe(true)
const pass = page => page.evaluate(async () => {
  const rows = await new Promise(resolve => {
    const open = indexedDB.open('lookleaf-reload')
    open.onsuccess = () => {
      if (!open.result.objectStoreNames.contains('sessions')) { open.result.close(); return resolve(0) }
      const count = open.result.transaction('sessions').objectStore('sessions').count()
      count.onsuccess = () => { open.result.close(); resolve(count.result) }
    }
  })
  return [sessionStorage.getItem('lookleaf-reload'), rows]
})

for (const [name, remove] of Object.entries({
  'AbortSignal.any': () => { delete AbortSignal.any }, 'Map.groupBy': () => { delete Map.groupBy }, CompressionStream: () => { delete globalThis.CompressionStream },
})) test('a browser without ' + name + ' gets a plain message', async ({ page }) => {
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  await page.addInitScript(remove)
  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(heading(page, 'Update your browser to use Lookleaf')).toBeVisible()
  await expect(page.getByText('Safari 17.4')).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(0)
  await fits(page)
  expect(problems).toEqual([])
  // Nothing was installed or stored.
  expect(await page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, (await indexedDB.databases()).length])).toEqual([0, 0])
})

test('the privacy page opens inside the app and leads back', async ({ page }) => {
  await createJournal(page)
  await openSettings(page, /^Privacy/)
  await expect(heading(page, 'How your data is handled')).toBeVisible()
  await expect(page.getByText('OpenDoers, which makes Lookleaf, cannot.')).toBeVisible()
  await expect(page.locator('main section').first().getByRole('listitem')).toHaveCount(5)
  await expect(page.getByText('Drive')).toHaveCount(0)
  await fits(page)
  await page.evaluate(() => history.back())
  await expect(heading(page, 'Settings')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Privacy/ })).toBeFocused()
  await expect(page.getByRole('button', { name: /^Privacy/ })).toBeInViewport()
  await page.getByRole('button', { name: /^Privacy/ }).click()
  await page.locator('main').getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(heading(page, 'Settings')).toBeVisible()
})

test('another page of the site removes the pass for a refresh', async ({ page }) => {
  await createJournal(page)
  await page.goto('/privacy')
  await expect.poll(() => pass(page)).toEqual([null, 0])
  await page.getByRole('link', { name: 'Open Lookleaf' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
})

test('focus returns after a question and after a change', async ({ page }) => {
  await createJournal(page)
  await addLook(page, { note: 'Linen shirt' })
  const more = page.getByRole('button', { name: 'More', exact: true })
  await more.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Delete', exact: true }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Delete this look?' })).toBeVisible()
  await isFocused(page.getByRole('button', { name: 'Cancel' }))
  await page.keyboard.press('Escape')
  await isFocused(more)
  await page.getByRole('button', { name: 'Favorite', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Favorite', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await isFocused(page.getByRole('button', { name: 'Favorite', exact: true }))
  await page.getByRole('button', { name: 'Edit', exact: true }).press('Enter')
  await page.getByLabel('Note').fill('Changed')
  await page.getByRole('button', { name: 'Cancel' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await isFocused(page.getByRole('button', { name: 'Cancel' }))
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await isFocused(page.getByRole('button', { name: 'Edit', exact: true }))
})

test('a problem disappears once it is corrected', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start your journal' }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill('Something else')
  await page.getByRole('button', { name: 'Create journal' }).click()
  await expect(page.getByRole('alert')).toContainText('not the same')
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await expect(page.getByRole('alert')).toBeHidden()
})

// A photo and a day are large enough to lie under a message for a moment.
const covered = page => page.evaluate(() => {
  const box = document.getElementById('toast').getBoundingClientRect()
  return [...document.querySelectorAll('#bar, #tabs, main button:not(.open, .day, .look), main input')].filter(node => {
    const { left, right, top, bottom } = node.getBoundingClientRect()
    return bottom > top && left < box.right && right > box.left && top < box.bottom && bottom > box.top
  }).map(node => node.id || node.textContent || node.getAttribute('aria-label'))
})
test('a short message covers neither the header, nor a button, nor the tabs', async ({ page }) => {
  const phone = page.viewportSize().width < 600, toast = page.locator('#toast')
  if (phone) await page.setViewportSize({ width: 390, height: 664 })
  await createJournal(page)
  await addLook(page, { note: 'Linen shirt' })
  await expect(toast).toHaveText('Saved')
  await expect.poll(() => covered(page)).toEqual([])
  for (const view of ['List', 'Calendar']) {
    await tab(page, 'Journal').click()
    await page.getByRole('button', { name: view, exact: true }).click()
    await addLook(page, { note: view })
    await lookAction(page, 'Delete')
    await page.getByRole('button', { name: 'Delete look' }).click()
    await expect(toast).toContainText('Deleted.')
    await expect.poll(() => covered(page)).toEqual([])
    await fits(page)
  }
})

test('says once, after a few looks, that clearing the browser deletes the journal', async ({ page }) => {
  const reminder = page.getByText('Clearing browser data deletes your looks.')
  await createJournal(page)
  for (const note of ['One', 'Two']) await addLook(page, { note })
  await tab(page, 'Journal').click()
  await expect(page.getByText('Two')).toBeVisible()
  await expect(reminder).toBeHidden()
  await addLook(page, { note: 'Three' })
  // It is there with the looks, so that none moves away from under a finger.
  await page.evaluate(() => {
    globalThis.late = false
    new MutationObserver(() => { if (document.querySelector('.look') && !document.querySelector('.notice')) globalThis.late = true })
      .observe(document.getElementById('main'), { subtree: true, childList: true })
  })
  await tab(page, 'Journal').click()
  await expect(reminder).toBeVisible()
  expect(await page.evaluate(() => globalThis.late)).toBe(false)
  await fits(page)
  // Not between a search and what it finds.
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(reminder).toBeHidden()
  await page.getByRole('button', { name: 'Close search' }).click()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(reminder).toBeHidden()
  await addLook(page, { note: 'Four' })
  await page.reload()
  await tab(page, 'Journal').click()
  await expect(page.getByText('Four')).toBeVisible()
  await expect(reminder).toBeHidden()
})

test('the reminder leads to a backup, and a backup makes it unnecessary', async ({ page }) => {
  await createJournal(page)
  for (const note of ['One', 'Two', 'Three']) await addLook(page, { note })
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Make a backup' }).click()
  await expect(heading(page, 'Back up')).toBeVisible()
  await unfold(page, 'Good to know')
  await expect(page.getByText('It needs the password you have today')).toBeVisible()
})

test('removing the journal from the lock screen takes a deliberate answer', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(page.getByRole('button', { name: 'Delete this journal' })).toBeHidden()
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await page.getByRole('button', { name: 'Delete this journal' }).click()
  await expect(page.getByRole('dialog')).toContainText('deleted for good')
  // Enter on the question keeps the journal.
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await unlock(page)
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
})

test('a file that is no backup is named as such', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open a backup' }).click()
  await page.getByLabel('Backup file').setInputFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(5000, 7) })
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Open backup' }).click()
  await expect(page.getByRole('alert')).toContainText('This is not a Lookleaf backup')
  // A translated page must not change the ending of the name.
  for (const place of [page.getByRole('alert'), page.locator('main form .hint')]) {
    expect(await place.getByText('.lookleaf', { exact: true }).evaluate(node => node.translate)).toBe(false)
  }
})

test('opens offline at an address that still carries a sign-in return', async ({ page, context }) => {
  await createJournal(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.goto('about:blank')
  await page.goto('/#lookleaf-return=fictional')
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await context.setOffline(false)
})

test('the notes about this version promise only what it has', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  await page.getByRole('button', { name: /Version and updates/ }).click()
  await page.getByText('What’s new').click()
  await expect(page.locator('details li')).not.toContainText('Drive')
})
