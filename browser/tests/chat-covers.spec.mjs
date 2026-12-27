// Several photos in one question, each with a cover or crop of its own. A photo
// whose cover was not finished never goes out, whatever happens to the others.
import { expect, test } from '@playwright/test'
import { ai, asked, box, choose, reply, secondTab, send, setAI, settled, startChat, wished } from './chat-provider.mjs'
import { fits, openSettings, picture, tab, unlock } from './helpers.mjs'

const RED = [200, 30, 30], GREEN = [30, 200, 30], BLUE = [30, 30, 200]
const tiles = page => page.locator('.tile'), named = (page, name) => page.getByRole('button', { name, exact: true })
const editor = page => page.getByRole('dialog', { name: 'Cover or crop' }), undone = page => page.getByText('is not fully covered or cropped yet.')
const open = (page, number) => page.locator('.tile .open').nth(number - 1).click()
async function drag(page) {
  const area = await page.locator('.stage').boundingBox()
  await page.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.6, { steps: 4 })
  await page.mouse.up()
  await expect(editor(page).getByRole('status')).toHaveText('One part is covered.')
}
async function close(page, how) {
  await editor(page).getByRole('button', { name: how, exact: true }).click()
  await expect(editor(page)).toHaveCount(0)
}
// Covers a photo, and the page goes away before Done.
async function leaveOpen(page, number) {
  await open(page, number)
  await drag(page)
  await page.waitForTimeout(600)
  await page.reload()
  await expect(undone(page)).toBeVisible()
}
async function start(page, ...colors) {
  page.on('dialog', dialog => dialog.accept()) // the browser's question before a refresh
  await startChat(page) // It does not ask before sending.
  await choose(page, ...colors.map(color => picture(color)))
  await expect(tiles(page)).toHaveCount(colors.length)
  await box(page).fill('Which one?')
}
async function blocked(page) {
  await expect(undone(page)).toBeVisible()
  await send(page).click()
  await expect(page.getByRole('alert')).toHaveText('First finish covering or cropping the photo, or use the original.')
  await asked(page, 0)
}
// The middle of the shirt of each photo that was sent, as a word.
const shirts = page => page.evaluate(() => Promise.all(globalThis.ai.requests.at(-1).input.at(-1).content.filter(part => part.type === 'input_image').map(async part => {
  const image = Object.assign(new Image(), { src: part.image_url })
  await image.decode()
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const color = [...context.getImageData(image.width / 2, image.height * 0.4, 1, 1).data.slice(0, 3)], most = Math.max(...color)
  return most < 60 ? 'covered' : ['red', 'green', 'blue'][color.indexOf(most)]
})))
async function sent(page, expected) {
  await expect(undone(page)).toBeHidden()
  await send(page).click()
  await asked(page, 1)
  expect(await shirts(page)).toEqual(expected)
}

for (const how of ['Done', 'Cancel']) test('an unfinished cover stays when the second photo ends with ' + how, async ({ page }) => {
  await start(page, RED, GREEN)
  await leaveOpen(page, 1)
  await open(page, 2)
  if (how === 'Done') await drag(page)
  await close(page, how)
  await blocked(page)
  await expect(undone(page)).toContainText('Photo 1 of 2')
  await fits(page)
  await named(page, 'Finish').click()
  await expect(editor(page).getByRole('status')).toHaveText('One part is covered.')
  await close(page, 'Done')
  await sent(page, ['covered', how === 'Done' ? 'covered' : 'green'])
})

for (const how of ['Done', 'Cancel']) test('three photos, two of them unfinished, are settled one by one with ' + how, async ({ page }) => {
  await start(page, RED, GREEN, BLUE)
  await leaveOpen(page, 1)
  await leaveOpen(page, 3)
  await open(page, 2)
  await close(page, 'Cancel')
  await expect(undone(page)).toContainText('Photo 1 of 3')
  await blocked(page)
  await named(page, 'Finish').click()
  await editor(page).getByRole('button', { name: how, exact: true }).click()
  if (how === 'Cancel') await named(page, 'Leave it as it was').click() // It asks first.
  await expect(editor(page)).toHaveCount(0)
  await expect(undone(page)).toContainText('Photo 3 of 3')
  await blocked(page)
  await page.waitForTimeout(600)
  await page.reload()
  await blocked(page)
  await named(page, 'Use the original').click()
  await sent(page, [how === 'Done' ? 'covered' : 'red', 'green', 'blue'])
})

test('it outlasts removed photos, a lock and another screen', async ({ page }) => {
  await start(page, RED, GREEN, BLUE)
  await leaveOpen(page, 2)
  await leaveOpen(page, 3)
  await named(page, 'Remove photo 1 of 3').click()
  await expect(undone(page)).toContainText('Photo 1 of 2')
  await openSettings(page)
  await named(page, 'Lock now').click()
  await unlock(page)
  await tab(page, 'Journal').click()
  await tab(page, 'Chat').click()
  await expect(tiles(page)).toHaveCount(2)
  await blocked(page)
  await named(page, 'Remove photo 1 of 2').click() // Its cover goes with it.
  await blocked(page)
  await named(page, 'Finish').click()
  await close(page, 'Done')
  await sent(page, ['covered'])
})

test('a second tab with the same question neither sends the photo nor forgets the cover', async ({ page, context }) => {
  await start(page, RED, GREEN)
  await settled(page)
  const other = await secondTab(page, context)
  await expect(tiles(other)).toHaveCount(2)
  await open(page, 1)
  await drag(page)
  await page.waitForTimeout(600)
  await box(other).fill('Which one for dinner?')
  await settled(other)
  await send(other).click()
  await expect(other.getByRole('alert')).toContainText('First finish covering')
  await expect(undone(other)).toBeVisible()
  await asked(other, 0)
  await page.reload()
  await expect(box(page)).toHaveValue('Which one for dinner?')
  await blocked(page)
})

// Each time a cover is begun counts for itself, whatever was decided before.
async function blockedIn(other) {
  await other.bringToFront()
  await send(other).click()
  await expect(other.getByRole('alert')).toContainText('First finish covering')
  await expect(undone(other)).toBeVisible()
  await asked(other, 0)
}
test('a cover that begins after Cancel in the other tab holds the photo there', async ({ page, context }) => {
  await start(page, RED)
  await settled(page)
  const other = await secondTab(page, context)
  await expect(tiles(other)).toHaveCount(1)
  await open(other, 1)
  await close(other, 'Cancel')
  await settled(other)
  await page.bringToFront()
  await open(page, 1)
  await drag(page)
  await settled(page)
  await box(other).fill('Fine for work?') // This tab writes the draft again.
  await settled(other)
  await blockedIn(other)
  await page.reload()
  await blocked(page)
})
test('a cover that goes on after the other tab used the photo as it was holds it there', async ({ page, context }) => {
  await start(page, RED)
  await leaveOpen(page, 1)
  const other = await secondTab(page, context)
  await expect(undone(other)).toBeVisible()
  await named(other, 'Use the original').click()
  await expect(undone(other)).toBeHidden()
  await settled(other)
  await page.bringToFront()
  await named(page, 'Finish').click()
  await expect(editor(page).getByRole('status')).toHaveText('One part is covered.')
  await settled(page)
  await blockedIn(other)
})
test('using the photo as it was does not settle a cover that began in the other tab meanwhile', async ({ page, context }) => {
  await start(page, RED)
  await leaveOpen(page, 1)
  const other = await secondTab(page, context)
  await expect(undone(other)).toBeVisible()
  await page.bringToFront()
  await named(page, 'Finish').click()
  await expect(editor(page)).toBeVisible()
  await settled(page)
  await box(other).fill('Fine for work?')
  await settled(other)
  await named(other, 'Use the original').click()
  await settled(other)
  await blockedIn(other)
})

test('a picture waits too, also for the photo that it does not use', async ({ page }) => {
  await start(page, RED, GREEN)
  await leaveOpen(page, 1)
  await named(page, 'Try on other clothes, photo 2 of 2').click()
  await page.getByRole('textbox', { name: 'Your wish' }).fill('A red dress')
  await open(page, 1)
  await close(page, 'Cancel')
  await expect(undone(page)).toBeVisible()
  await named(page, 'Make picture').click()
  await expect(page.getByRole('alert')).toContainText('First finish covering')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await wished(page, 0)
  // Without the wish, the photo is still in the question, and so is its cover.
  await named(page, 'Cancel').click()
  await named(page, 'Try on other clothes, photo 1 of 2').click()
  await named(page, 'Remove the photo').click()
  await expect(tiles(page)).toHaveCount(2)
  await blocked(page)
})

test('a cover made for a wish also counts for the question, after a refresh too', async ({ page }) => {
  await start(page, RED, GREEN)
  await named(page, 'Try on other clothes, photo 1 of 2').click()
  await leaveOpen(page, 1)
  await named(page, 'Finish').click()
  await close(page, 'Done')
  await named(page, 'Cancel').click()
  await expect(tiles(page)).toHaveCount(2)
  await expect(box(page)).toHaveValue('Which one?')
  await sent(page, ['covered', 'green'])
})

test('Ask again waits for the photos of the last question', async ({ page }) => {
  await start(page, RED, GREEN)
  await setAI(page, { lost: true })
  await send(page).click()
  await expect(named(page, 'Ask again')).toBeVisible()
  await box(page).fill('And now?')
  await leaveOpen(page, 1)
  await named(page, 'Ask again').click()
  await expect(page.getByRole('alert')).toContainText('First finish covering')
  await asked(page, 0) // counted since the refresh
})

test('in a conversation, the photos of the last question keep their covers apart', async ({ page }) => {
  await start(page, RED, GREEN)
  await send(page).click()
  await asked(page, 1)
  await ai(page, 'reply', 'The second.')
  await expect(reply(page).last()).toContainText('The second.')
  await box(page).fill('And for work?')
  await leaveOpen(page, 1)
  await open(page, 2)
  await close(page, 'Cancel')
  await blocked(page)
  await box(page).fill('')
  await page.waitForTimeout(600)
  await page.reload()
  await box(page).fill('And for work?')
  await blocked(page)
})

test('Escape never leaves a covered photo without asking', async ({ page }) => {
  await start(page, RED, GREEN)
  await open(page, 1)
  await drag(page)
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(100) }
  // Chrome closes the editor in the end. Then the cover is still unfinished.
  if (await editor(page).count()) return
  await blocked(page)
  await named(page, 'Finish').click()
  await close(page, 'Done')
  await sent(page, ['covered', 'green'])
})
