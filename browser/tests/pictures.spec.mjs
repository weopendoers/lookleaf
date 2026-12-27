import { expect, test } from '@playwright/test'
import { PASSWORD, addLook, createJournal, heading, lookAction, picture, shown, tab } from './helpers.mjs'

// Runs in the page, on a journal of its own, before any screen uses it.
async function chatWithPhotos(page) {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Start your journal' })).toBeVisible()
  await page.evaluate(async ({ PASSWORD, bytes }) => {
    const [{ create }, { createStore }, edit, { preparePhoto }, { createPictures }] = await Promise.all(
      ['./vault/vault.mjs', './journal/store.mjs', './journal/edit.mjs', './photo.mjs', './screens/pictures.mjs'].map(path => import(path)))
    const vault = await create(PASSWORD), store = createStore(vault), file = new Blob([new Uint8Array(bytes)], { type: 'image/png' })
    const inLook = await preparePhoto(file), asked = await preparePhoto(file), elsewhere = crypto.randomUUID(), conversation = crypto.randomUUID()
    const plain = ({ blob, ...photo }) => photo, named = ({ id, width, height }) => ({ id, width, height })
    const look = await store.update((journal, clock) => edit.addLook(journal, clock, { photos: [plain(inLook)] }), { photos: new Map([[inLook.id, inLook.blob]]) })
    const photos = [{ ...named(inLook), look }, named(asked), { ...named(asked), id: elsewhere }]
    await store.update((journal, clock) => {
      journal.conversations[conversation] = { created: Date.now(), title: { value: '', at: clock.tick() }, useAbout: { value: false, at: clock.tick() },
        messages: { [crypto.randomUUID()]: { role: 'user', text: 'Fictional question', at: clock.tick(), photos } } }
    }, { chatPhotos: [{ conversation, id: asked.id, blob: asked.blob }] })
    const scope = new AbortController(), pictures = createPictures({ vault, store, signal: scope.signal })
    document.querySelector('main').replaceChildren(...photos.map((photo, i) => { const frame = pictures.frame({ ...photo, conversation }, 'Photo ' + (i + 1)); frame.style.width = '6rem'; return frame }))
    globalThis.deleteLook = () => store.update((journal, clock) => edit.deleteLook(journal, clock, look))
  }, { PASSWORD, bytes: [...picture().buffer] })
}
const words = image => image.evaluate(node => getComputedStyle(node.parentElement, '::after').content)

test('a message shows photos of looks and photos that were only asked about', async ({ page }) => {
  await chatWithPhotos(page)
  await shown(page.getByAltText('Photo 1'))
  await shown(page.getByAltText('Photo 2'))
  await expect.poll(() => words(page.getByAltText('Photo 3'))).toContain('This photo is not on this device')
  // Every photo keeps its place, whether it is here or not.
  expect(await page.getByAltText('Photo 3').evaluate(node => Math.round(node.parentElement.getBoundingClientRect().height))).toBe(128)
  await page.evaluate(() => globalThis.deleteLook())
  await expect.poll(() => words(page.getByAltText('Photo 1'))).toContain('This look was deleted')
  expect(await page.getByAltText('Photo 1').getAttribute('src')).toBeNull()
  await shown(page.getByAltText('Photo 2'))
})

// The keys of all photos in this browser, before removing some of them.
const photoKeys = (page, remove = '') => page.evaluate(remove => new Promise((resolve, reject) => {
  const opening = indexedDB.open('lookleaf-vault')
  opening.onerror = () => reject(opening.error)
  opening.onsuccess = () => {
    const tx = opening.result.transaction('photos', 'readwrite'), photos = tx.objectStore('photos'), keys = photos.getAllKeys()
    keys.onsuccess = () => { for (const key of keys.result) if (remove && key.includes(remove)) photos.delete(key) }
    tx.oncomplete = () => { opening.result.close(); resolve(keys.result) }
  }
}), remove)

test('the list shows small copies and makes a missing one again', async ({ page }) => {
  await createJournal(page)
  await addLook(page, { file: picture(undefined, undefined, 1200, 1600) })
  const small = async () => (await photoKeys(page)).filter(key => key.includes('/small/')).length
  const inList = page.locator('.look img'), size = image => image.evaluate(node => [node.naturalWidth, node.naturalHeight])
  await shown(page.getByAltText(/^Look from/))
  expect(await size(page.getByAltText(/^Look from/))).toEqual([1200, 1600])
  await tab(page, 'Journal').click()
  await shown(inList)
  expect(await size(inList)).toEqual([480, 640])
  await expect.poll(small).toBe(1)
  await photoKeys(page, '/small/')
  expect(await small()).toBe(0)
  await page.reload()
  await expect(heading(page, 'Journal')).toBeVisible()
  await shown(inList)
  await expect.poll(small).toBe(1)
  await inList.click()
  await lookAction(page, 'Delete')
  await page.getByRole('button', { name: 'Delete look' }).click()
  await expect(inList).toHaveCount(0)
  expect(await photoKeys(page)).toEqual([])
})
