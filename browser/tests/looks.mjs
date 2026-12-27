// Journals with many looks, drawn in the page. No real people or photos.
import { expect } from '@playwright/test'
import { PASSWORD, tab, unlock } from './helpers.mjs'

// looks: [{date, note, liked, photos, ai}]. Opens the journal on the Journal tab,
// as a list or as the calendar.
export async function openWith(page, looks, url = '/', view = 'list') {
  await page.goto(url)
  await expect(page.getByRole('button', { name: 'Start your journal' })).toBeVisible()
  await page.evaluate(async ({ PASSWORD, looks }) => {
    const [{ create }, { createStore }, edit, { preparePhoto }] = await Promise.all(
      ['./vault/vault.mjs', './journal/store.mjs', './journal/edit.mjs', './photo.mjs'].map(path => import(path)))
    const canvas = Object.assign(document.createElement('canvas'), { width: 450, height: 600 }), c = canvas.getContext('2d')
    const tones = ['#2f5c78', '#a65a3a', '#3f6b4a', '#8a6d9b', '#c9a24a', '#444b55', '#b5595f', '#dfe3e6'], walls = ['#e6ded0', '#dbe1e0', '#ece6e1', '#d9d5cc']
    const block = (color, ...box) => { c.fillStyle = color; c.beginPath(); c.roundRect(...box, 14); c.fill() }
    const drawn = []
    for (let i = 0; i < Math.min(12, looks.length + 4); i++) {
      block(walls[i % 4], -20, -20, 490, 640)
      block('#c4b7a3', -20, 530, 490, 100)
      c.fillStyle = ['#8d5b3f', '#d9a981', '#5b3a29'][i % 3]
      c.beginPath(); c.arc(225, 105, 38, 0, 7); c.fill()
      block(tones[(i * 3 + 2) % 8], 165, 310, 54, 230); block(tones[(i * 3 + 2) % 8], 231, 310, 54, 230)
      block(tones[i % 8], 150, 150, 150, 190); block(tones[i % 8], 118, 158, 40, 170); block(tones[i % 8], 292, 158, 40, 170)
      block('#33302d', 155, 530, 64, 22); block('#33302d', 231, 530, 64, 22)
      drawn.push(await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.9)))
    }
    const vault = await create(PASSWORD), store = createStore(vault), ready = await Promise.all(drawn.map(blob => preparePhoto(blob)))
    const files = new Map(), list = looks.map(({ photos = 1, ai, ...look }, i) => ({ ...look, created: Date.now() + i, photos: Array.from({ length: photos }, (_, k) => {
      const { blob, ...photo } = ready[(i + k) % ready.length], id = crypto.randomUUID()
      files.set(id, blob)
      return { ...photo, id, ...(ai ? { ai } : {}) }
    }) }))
    await store.update((journal, clock) => { for (const look of list) edit.addLook(journal, clock, look) }, { photos: files })
    vault.close()
  }, { PASSWORD, looks })
  await page.reload()
  await unlock(page)
  await tab(page, 'Journal').click()
  if (view === 'list') {
    await page.getByRole('button', { name: 'List', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
  }
}
const NOTES = ['Linen shirt, rolled sleeves', 'Office day', 'Rain jacket over a grey sweater', '', 'Dinner with friends', 'Too warm for wool', 'New belt', '']
// count looks, one every other day back from May 30, 2026.
export const many = count => Array.from({ length: count }, (_, i) => ({ liked: i % 9 === 4, note: NOTES[i % 8], photos: i % 13 === 3 ? 3 : 1, ai: i === 2,
  date: new Date(Date.UTC(2026, 4, 30 - i * 2)).toISOString().slice(0, 10) }))
