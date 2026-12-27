import { expect, test } from '@playwright/test'
import { addLook, createJournal, fits, heading, lookAction, openSettings, picture, shown, tab, unlock } from './helpers.mjs'

const note = page => page.getByLabel('Note'), chosen = page => page.getByAltText('The photo you chose')
async function start(page, words = 'Half a note') {
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(chosen(page)).toBeVisible()
  await note(page).fill(words)
  await page.getByLabel('Date', { exact: true }).fill('2026-04-30')
}
async function isBack(page, words = 'Half a note') {
  await expect(page.getByText('Unfinished look')).toBeVisible()
  await expect(note(page)).toHaveValue(words)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-04-30')
  await shown(chosen(page))
}
const stored = page => page.evaluate(() => new Promise(resolve => {
  const open = indexedDB.open('lookleaf-vault')
  open.onsuccess = () => {
    const tx = open.result.transaction(['state', 'photos']), keys = tx.objectStore('state').getAllKeys(), photos = tx.objectStore('photos').getAllKeys()
    tx.oncomplete = () => { open.result.close(); resolve([keys.result.filter(key => key.startsWith('draft/')).length, photos.result.filter(key => !key.includes('/small/')).length]) }
  }
}))

for (const minutes of [2, 1]) test('an unfinished look survives the automatic lock after ' + minutes + ' min', async ({ page }) => {
  await page.clock.install()
  await createJournal(page)
  if (minutes !== 2) {
    await openSettings(page)
    await page.getByLabel('Lock after').fill(String(minutes))
    await page.getByLabel('Lock after').press('Enter')
    await expect(page.locator('#toast')).toHaveText('Saved.')
  }
  await start(page)
  await page.clock.fastForward(1000)
  await expect.poll(() => stored(page)).toEqual([1, 1])
  await page.clock.fastForward((minutes + 1) * 60_000)
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await unlock(page)
  await isBack(page)
  await fits(page)
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(heading(page, 'Thursday, April 30, 2026')).toBeVisible()
  await expect(page.getByText('Half a note')).toBeVisible()
  await expect.poll(() => stored(page)).toEqual([0, 1])
})

test('an unfinished look survives the Lock button while the automatic lock is off', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  await page.getByLabel('Lock automatically').uncheck()
  await expect(page.getByLabel('Lock after')).toBeHidden()
  await start(page)
  await expect.poll(() => stored(page)).toEqual([1, 1])
  await page.waitForTimeout(500) // The words follow the photo a moment later.
  // Another tab locks everything while this one still has the draft open.
  const other = await page.context().newPage()
  await other.goto('/')
  await unlock(other)
  await openSettings(other)
  await other.getByRole('button', { name: 'Lock now' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await unlock(page)
  await isBack(page)
})

test('an unfinished look survives a refresh and a restart, and can be discarded', async ({ page, context }) => {
  await createJournal(page)
  await start(page)
  // A saved draft needs no question from the browser before a refresh.
  await expect.poll(() => stored(page)).toEqual([1, 1])
  await page.waitForTimeout(500)
  let asked = 0
  page.on('dialog', dialog => { asked++; void dialog.accept() })
  await page.reload()
  await isBack(page)
  expect(asked).toBe(0)
  await page.close({ runBeforeUnload: false })
  const next = await context.newPage()
  await next.goto('/')
  await unlock(next)
  await tab(next, 'Journal').click()
  await expect(next.getByText('Unfinished look')).toBeVisible()
  await fits(next)
  await next.getByRole('button', { name: 'Continue' }).click()
  await isBack(next)
  await next.getByRole('button', { name: 'Discard' }).click()
  await next.getByRole('button', { name: 'Keep editing' }).click()
  await expect(note(next)).toHaveValue('Half a note')
  await next.getByRole('button', { name: 'Discard' }).click()
  await next.getByRole('button', { name: 'Discard look' }).click()
  await expect(note(next)).toHaveValue('')
  await expect(chosen(next)).toBeHidden()
  await expect.poll(() => stored(next)).toEqual([0, 0])
  await next.getByRole('button', { name: 'Cancel' }).click()
  await expect(next.getByText('Unfinished look')).toBeHidden()
})

test('a refresh asks first while the last words are not in the draft yet', async ({ page }) => {
  await createJournal(page)
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(chosen(page)).toBeVisible()
  // The vault is busy: nothing can be saved.
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('Full', 'QuotaExceededError') } })
  await note(page).pressSequentially('Not saved')
  await page.waitForTimeout(600)
  const dialog = page.waitForEvent('dialog')
  void page.reload().catch(() => {})
  const question = await dialog
  expect(question.type()).toBe('beforeunload')
  await question.dismiss()
  await expect(note(page)).toHaveValue('Not saved')
})

test('changing a note while another tab changes it keeps both', async ({ page, context }) => {
  await createJournal(page)
  await addLook(page, { note: 'Linen shirt' })
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Journal').click()
  await other.getByRole('button', { name: /Linen shirt/ }).click()
  await lookAction(other, 'Edit')
  await other.getByLabel('Note').fill('Linen shirt and a belt')
  await lookAction(page, 'Edit')
  await page.getByLabel('Note').fill('Linen shirt and sandals')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Linen shirt and sandals')).toBeVisible()
  await other.getByRole('button', { name: 'Save', exact: true }).click()
  for (const each of [page, other]) {
    await expect(each.locator('.note')).toContainText('Linen shirt and sandals')
    await expect(each.locator('.note')).toContainText('Linen shirt and a belt')
  }
})

// The same unfinished look, open in two tabs.
async function inTwoTabs(page, context) {
  await createJournal(page)
  await start(page, 'Linen shirt')
  await expect.poll(() => stored(page)).toEqual([1, 1])
  await page.waitForTimeout(500)
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Journal').click()
  await other.getByRole('button', { name: 'Continue' }).click()
  await isBack(other, 'Linen shirt')
  return other
}

test('a look finished in one tab is finished in the other', async ({ page, context }) => {
  const other = await inTwoTabs(page, context)
  await other.getByRole('button', { name: 'Save look' }).click()
  await expect(heading(other, 'Thursday, April 30, 2026')).toBeVisible()
  await expect(page.getByText('This look was saved in another tab.')).toBeVisible()
  await expect(note(page)).toHaveValue('')
  await expect(chosen(page)).toBeHidden()
  await fits(page)
  // The next look here is a new one.
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await note(page).fill('Another note')
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByText('Another note')).toBeVisible()
  await tab(page, 'Journal').click()
  await expect(page.locator('.look')).toHaveCount(2)
  await expect(page.getByText('Unfinished look')).toBeHidden()
  expect((await stored(page))[0]).toBe(0)
})

test('other words in the second tab stay and can be saved', async ({ page, context }) => {
  const other = await inTwoTabs(page, context)
  await note(page).fill('Linen shirt and sandals')
  await page.waitForTimeout(500)
  await other.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByText('Already saved in another tab. Saving here adds it again.')).toBeVisible()
  await expect(note(page)).toHaveValue('Linen shirt and sandals')
  await expect.poll(async () => (await stored(page))[0]).toBe(1)
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByText('Linen shirt and sandals')).toBeVisible()
  await tab(page, 'Journal').click()
  await expect(page.locator('.look')).toHaveCount(2)
})

test('changes to a look that were saved in one tab are no longer open in the other', async ({ page, context }) => {
  await createJournal(page)
  await addLook(page, { note: 'Linen shirt' })
  await lookAction(page, 'Edit')
  await page.getByLabel('Note').fill('Linen shirt and a belt')
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture([120, 40, 40]))
  await expect(page.locator('.shot')).toHaveCount(2)
  await page.waitForTimeout(500)
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Journal').click()
  await other.getByRole('button', { name: /Linen shirt/ }).click()
  await expect(other.getByText('Unfinished changes')).toBeVisible()
  await other.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(other.locator('.note')).toHaveText('Linen shirt and a belt')
  await expect(page.getByText('Your changes were saved in another tab.')).toBeVisible()
  await expect(page.locator('.shot')).toHaveCount(2)
  await page.getByLabel('Note').fill('Linen shirt, a belt and a hat')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.note')).toHaveText('Linen shirt, a belt and a hat')
  await expect(page.locator('.photos img')).toHaveCount(2)
})
