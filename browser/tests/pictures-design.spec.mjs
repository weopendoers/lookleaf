// Adding a look and editing a photo: room for the photo, and nothing too small to tap.
import { expect, test } from '@playwright/test'
import { ai, choose, person, pictureAnswer, startChat, wished } from './chat-provider.mjs'
import { createJournal, fits, fitsNarrow, picture, shown } from './helpers.mjs'

const small = page => page.evaluate(() => [...document.querySelectorAll('main button, dialog button, main :is(textarea, input[type=date]), main .check > label')]
  .filter(node => node.checkVisibility()).filter(node => { const { width, height } = node.getBoundingClientRect(); return height < 43.9 || width < 43.9 })
  .map(node => node.getAttribute('aria-label') || node.textContent || node.id))
const WIDE = picture(undefined, undefined, 1200, 500), TALL = picture(undefined, undefined, 400, 1200)

test('adding a look: photos of any shape fit, and everything can be tapped', async ({ page }) => {
  await createJournal(page)
  await page.getByRole('button', { name: 'Add a look' }).click()
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
  const photos = page.locator('.shot img')
  for (const file of [picture(), WIDE, TALL]) {
    await page.getByLabel('Photo', { exact: true }).setInputFiles(file)
    await shown(photos)
    const { width, height } = await photos.boundingBox(), whole = await photos.evaluate(node => node.naturalWidth / node.naturalHeight)
    expect(width / height).toBeCloseTo(whole, 1) // Nothing is cut off.
    expect(height).toBeLessThan(page.viewportSize().height * 0.75)
    expect(await small(page)).toEqual([])
    await fitsNarrow(page)
    await page.getByRole('button', { name: 'Remove photo' }).click()
  }
  await page.getByLabel('Photo', { exact: true }).setInputFiles([picture(), WIDE, TALL])
  await expect(photos).toHaveCount(3, { timeout: 20_000 }) // One after the other, which takes long on a slow machine.
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
  await page.getByRole('button', { name: 'Separate looks' }).click()
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
})

test('covering: the whole photo and the button that finishes are on the screen together', async ({ page }) => {
  await startChat(page)
  for (const file of [picture(), WIDE, TALL]) {
    await choose(page, file)
    await page.locator('.tile .open').first().click()
    const editor = page.getByRole('dialog', { name: 'Cover or crop' })
    for (const [width, height] of [[320, 568], [390, 844], [1280, 800]]) {
      await page.setViewportSize({ width, height })
      await expect(editor.locator('canvas')).toBeInViewport({ ratio: 0.99 })
      await expect(editor.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 0.99 })
      await fits(page)
      // A box is drawn where the finger is, so the area and the photo are the same.
      const [stage, canvas] = await Promise.all(['.stage', '.stage canvas'].map(part => editor.locator(part).boundingBox()))
      expect(Math.abs(stage.width - canvas.width) + Math.abs(stage.height - canvas.height)).toBeLessThan(1)
    }
    expect((await small(page)).filter(name => ['Crop instead', 'Undo', 'Done', 'Cancel'].includes(name))).toEqual([])
    await editor.getByRole('button', { name: 'Cancel' }).click()
    await page.locator('.tile .remove').click()
  }
})

test('trying on clothes: photo, wish and one button, a notice without scrolling, and a result with its buttons', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 664 })
  const named = name => page.getByRole('button', { name, exact: true }), height = page.viewportSize().height
  // Nothing covers it: a tap in its middle reaches it.
  const seen = control => expect.poll(() => control.evaluate((node, height) => {
    const { x, y, width, height: high, bottom } = node.getBoundingClientRect(), top = document.elementFromPoint(x + width / 2, y + high / 2)
    return y >= 0 && bottom <= height && (node.contains(top) || node.parentElement.contains(top))
  }, height)).toBe(true)
  await startChat(page)
  await named('Try on other clothes').click()
  await expect(page.locator('.composer').getByRole('button', { name: 'Add photo' })).toBeHidden() // The large place does it.
  await choose(page, person('dress'))
  const wish = page.getByRole('textbox', { name: 'Your wish' }), make = page.locator('.composer').getByRole('button', { name: 'Make picture' })
  for (const control of [page.locator('.tile .picture'), page.getByText('Cover or crop'), wish, make]) await seen(control)
  const [photo, words, go] = await Promise.all([page.locator('.tile .picture'), wish, make].map(control => control.boundingBox()))
  expect(photo.y + photo.height).toBeLessThan(words.y)
  expect(words.y + words.height).toBeLessThan(go.y)
  expect(await small(page)).toEqual([])
  await wish.fill('A red dress')
  await make.click()
  const notice = page.getByRole('dialog')
  await expect(notice).toBeVisible()
  expect(await notice.locator('.review-body').evaluate(node => node.scrollHeight - node.clientHeight)).toBeLessThan(2)
  await notice.getByRole('checkbox').check()
  await notice.getByRole('button', { name: 'Make picture' }).click()
  await wished(page, 1)
  await ai(page, 'picture', pictureAnswer(person('dress')))
  await shown(page.getByAltText('Picture made by AI'))
  for (const name of ['Try another', 'Save to Journal', 'Ask about it']) await seen(named(name))
  await expect(page.locator('.wish figure')).toBeHidden() // The result shows it, larger.
  expect(await small(page)).toEqual([])
  if (!isMobile) return
  await named('Show original').click()
  await expect(named('Save original')).toBeVisible()
  await expect(named('Save to Journal')).toBeHidden()
})

test('another try without the original on this device asks for a photo again', async ({ page }) => {
  await startChat(page)
  await page.getByRole('button', { name: 'Try on other clothes' }).click()
  await choose(page, person('dress'))
  await page.getByRole('textbox', { name: 'Your wish' }).fill('A red dress')
  await page.locator('.composer').getByRole('button', { name: 'Make picture' }).click()
  await page.getByRole('dialog').getByRole('checkbox').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Make picture' }).click()
  await wished(page, 1)
  await ai(page, 'picture', pictureAnswer(person('suit')))
  await shown(page.getByAltText('Picture made by AI'))
  await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lookleaf-vault')
    open.onsuccess = () => {
      const change = open.result.transaction('photos', 'readwrite'), photos = change.objectStore('photos')
      photos.clear()
      change.oncomplete = () => { open.result.close(); resolve() }
    }
  }))
  await page.reload()
  await page.getByRole('button', { name: 'Try another' }).click()
  await expect(page.locator('.composer')).toContainText('Try on other clothes')
  await expect(page.locator('.composer').getByRole('button', { name: 'Add photo' })).toBeVisible()
  await wished(page, 0) // since the reload
})
