import { deflateSync } from 'node:zlib'
import { expect } from '@playwright/test'

export const PASSWORD = 'Fictional rehearsal only'
export const NEXT_PASSWORD = 'Fictional replacement words'

const table = Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ i >>> 1 : i >>> 1; return i >>> 0 })
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4)
  let crc = 0xffffffff
  for (const byte of body) crc = table[(crc ^ byte) & 255] ^ crc >>> 8
  head.writeUInt32BE(data.length)
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([head, body, tail])
}
// A drawn outfit in flat colors. No real person and no real photo.
export function picture(top = [47, 92, 120], bottom = [60, 60, 70], width = 600, height = 800) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = Math.abs(x / width - 0.5), h = y / height
    const color = h > 0.25 && h < 0.55 && dx < 0.17 ? top : h >= 0.55 && h < 0.88 && dx < 0.14 && dx > 0.02 ? bottom : [226, 220, 210]
    raw.set(color, y * (width * 3 + 1) + 1 + x * 3)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  return { name: 'outfit.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]) }
}

export const tab = (page, name) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true })
export const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true })

// With Google Drive, or without it.
export const startHere = page => page.getByRole('button', { name: /^(Use this browser only|Start your journal)$/ })

export async function createJournal(page, url = '/') {
  await page.goto(url)
  await startHere(page).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create journal' }).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
  await showList(page)
}
// The list, which this device remembers. It shows looks of every month.
export async function showList(page) {
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(heading(page, 'Journal')).toBeVisible()
}
export async function unlock(page, password = PASSWORD) {
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
}
export async function addLook(page, { note, date = '2026-05-01', file = picture() } = {}) {
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(file)
  await expect(page.getByAltText('The photo you chose')).toBeVisible()
  await page.getByLabel('Date', { exact: true }).fill(date)
  if (note) await page.getByLabel('Note').fill(note)
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible()
}
// Edit or Delete, in the menu of a look.
export async function lookAction(page, name) {
  if (name === 'Edit') return page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name, exact: true }).click()
}
// A photo that really decoded, not only an element.
export const shown = image => expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth)).toBeGreaterThan(0)
export async function openSettings(page, name) {
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  if (name) await page.getByRole('button', { name }).click()
}
// Nothing may be cut off or scroll sideways, at any width. Not innerWidth: on a
// phone it grows with a page that is too wide, so the two are always the same.
export const fits = page => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
// The same on narrow phones, with short and tall screens.
export async function fitsNarrow(page) {
  const before = page.viewportSize()
  for (const [width, height] of [[320, 568], [360, 740], [375, 664], [375, 812]]) {
    await page.setViewportSize({ width, height })
    await fits(page)
  }
  await page.setViewportSize(before)
}
// Changes with every save of the journal in this browser.
export const revision = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lookleaf-vault')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const read = open.result.transaction('state').objectStore('state').get('header')
    read.onsuccess = () => { open.result.close(); resolve(read.result?.revision) }
  }
}))
// One row of the More list on a screen.
export async function fromMore(page, name) {
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name, exact: true }).click()
}
// What is seldom needed is folded away.
export async function unfold(page, text) {
  const part = page.locator('details', { has: page.getByText(text, { exact: true }) })
  if (await part.getAttribute('open') === null) await part.locator('summary').click()
}
