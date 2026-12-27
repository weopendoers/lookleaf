import { expect, test } from '@playwright/test'
import { picture, shown } from './helpers.mjs'

// Runs pickLooks as Chat does: on top of another screen of an open journal.
async function pickFrom(page, looks, max) {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start your journal' })).toBeVisible()
  await page.evaluate(async ({ looks, max, bytes }) => {
    const [{ create }, { createStore }, edit, { preparePhoto }, { pickLooks }] = await Promise.all(
      ['./vault/vault.mjs', './journal/store.mjs', './journal/edit.mjs', './photo.mjs', './screens/journal/index.mjs'].map(path => import(path)))
    const vault = await create('Fictional rehearsal only'), store = createStore(vault), file = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
    const ids = []
    for (const { photos = 1, ...look } of looks) {
      const list = []
      for (let i = 0; i < photos; i++) list.push(await preparePhoto(file))
      ids.push(await store.update((journal, clock) => edit.addLook(journal, clock, { ...look, photos: list.map(({ blob, ...photo }) => photo) }),
        { photos: new Map(list.map(photo => [photo.id, photo.blob])) }))
    }
    globalThis.removeLook = i => store.update((journal, clock) => edit.deleteLook(journal, clock, ids[i]))
    globalThis.scope = new AbortController()
    const start = () => { globalThis.picked = null; pickLooks({ vault, store, signal: scope.signal }, { max }).then(async photos => {
      globalThis.picked = await Promise.all(photos.map(async photo => ({ ...photo, known: ids.indexOf(photo.look), bytes: (await vault.photo(photo.id)).size })))
    }) }
    const open = document.createElement('button')
    open.textContent = 'Choose earlier looks'
    open.onclick = start
    document.querySelector('main').replaceChildren(open)
  }, { looks, max, bytes: [...picture().buffer] })
  await page.getByRole('button', { name: 'Choose earlier looks' }).click()
}
const picked = page => expect.poll(() => page.evaluate(() => globalThis.picked?.map(photo => [photo.known, photo.date, photo.bytes === photo.size])))
const three = [{ date: '2026-05-01', note: 'Linen shirt' }, { date: '2026-05-02', note: 'Rain jacket', photos: 2 }, { date: '2025-12-24', note: 'Velvet blazer', liked: true }]

test('chooses several photos of earlier looks, no more than fit', async ({ page }) => {
  await pickFrom(page, three, 2)
  const sheet = page.getByRole('dialog', { name: 'Choose looks' }), add = sheet.getByRole('button', { name: /^Add/ })
  await expect(add).toBeDisabled()
  await shown(sheet.getByRole('button', { name: /Linen shirt/ }).locator('img'))
  await sheet.getByRole('button', { name: /Velvet blazer/ }).click()
  await sheet.getByRole('button', { name: /Rain jacket.*Photo 2/ }).click()
  await expect(sheet.getByRole('button', { name: /Linen shirt/ })).toBeDisabled()
  await expect(sheet.getByRole('status')).toHaveText('That is all 2 that fit.')
  await add.click()
  await picked(page).toEqual([[2, '2025-12-24', true], [1, '2026-05-02', true]])
  await expect(page.getByRole('button', { name: 'Choose earlier looks' })).toBeFocused()
})

test('one look replaces the other when only one fits, and Escape chooses nothing', async ({ page }) => {
  await pickFrom(page, three, 1)
  const sheet = page.getByRole('dialog', { name: 'Choose looks' })
  await sheet.getByRole('button', { name: /Linen shirt/ }).press('Enter')
  await sheet.getByRole('button', { name: /Velvet blazer/ }).press('Enter')
  await sheet.getByRole('button', { name: 'Add' }).press('Enter')
  await picked(page).toEqual([[2, '2025-12-24', true]])
  await page.getByRole('button', { name: 'Choose earlier looks' }).click()
  await sheet.getByRole('button', { name: /Linen shirt/ }).click()
  await page.keyboard.press('Escape')
  await picked(page).toEqual([])
})

test('a look deleted meanwhile cannot be chosen, and a lock closes the choice', async ({ page }) => {
  await pickFrom(page, three, 3)
  const sheet = page.getByRole('dialog', { name: 'Choose looks' })
  await sheet.getByRole('button', { name: /Linen shirt/ }).click()
  await page.evaluate(() => globalThis.removeLook(0))
  await expect(sheet.getByRole('button', { name: /Linen shirt/ })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: /^Add/ })).toBeDisabled()
  await page.evaluate(() => globalThis.scope.abort())
  await expect(sheet).toBeHidden()
  await picked(page).toEqual([])
})
