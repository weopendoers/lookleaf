import { expect, test } from '@playwright/test'
import { PASSWORD, addLook, createJournal, fits, fitsNarrow, heading, picture, shown, tab, unlock } from './helpers.mjs'

const chosen = page => page.getByAltText('The photo you chose'), files = page => page.getByLabel('Photo', { exact: true })
const apart = page => page.getByRole('button', { name: 'Separate looks' }), together = page => page.getByRole('button', { name: 'One look' })
const saved = page => page.getByRole('button', { name: 'More', exact: true })
const start = async page => { await createJournal(page); await page.getByRole('button', { name: 'Add a look', exact: true }).click() }
// A camera picture, with a day taken and a rotation if wanted.
async function jpeg(page, { day, turned = false, width = 80, height = 40, name = 'IMG_1.jpg' } = {}) {
  const bytes = await page.evaluate(async ({ day, turned, width, height }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height }), context = canvas.getContext('2d')
    context.fillStyle = 'red'; context.fillRect(0, 0, width / 2, height)
    context.fillStyle = 'blue'; context.fillRect(width / 2, 0, width / 2, height)
    const plain = new Uint8Array(await (await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.95))).arrayBuffer())
    if (!day && !turned) return [...plain]
    const exif = new Uint8Array(100), view = new DataView(exif.buffer), text = (at, value) => exif.set([...value].map(c => c.charCodeAt(0)), at)
    view.setUint16(0, 0xffe1); view.setUint16(2, 98); text(4, 'Exif\0\0MM\0*'); view.setUint32(14, 8)
    const entry = (at, tag, type, count) => { view.setUint16(10 + at, tag); view.setUint16(12 + at, type); view.setUint32(14 + at, count) }
    view.setUint16(18, 2)
    entry(10, 0x0112, 3, 1); view.setUint16(28, turned ? 6 : 1)
    entry(22, 0x8769, 4, 1); view.setUint32(40, 38)
    view.setUint16(48, 1); entry(40, 0x9003, 2, 20); view.setUint32(58, 60)
    text(70, (day ?? '0000-00-00').replaceAll('-', ':') + ' 09:30:00')
    return [...plain.slice(0, 2), ...exif, ...plain.slice(2)]
  }, { day, turned, width, height })
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) }
}
// The photos waiting in Chat.
const asked = page => page.getByRole('button', { name: /^Remove (the photo|photo )/ })
const stored = page => page.evaluate(() => new Promise(resolve => {
  const open = indexedDB.open('lookleaf-vault')
  open.onsuccess = () => {
    const tx = open.result.transaction(['state', 'photos']), keys = tx.objectStore('state').getAllKeys(), photos = tx.objectStore('photos').getAllKeys()
    tx.oncomplete = () => { open.result.close(); resolve([keys.result.filter(key => key.startsWith('draft/')).length, photos.result.filter(key => key.split('/')[1] === 'look').length]) }
  }
}))

test('photo and buttons fit on a small phone, and the page fits when empty', async ({ page }, { project }) => {
  if (project.name === 'phone') await page.setViewportSize({ width: 390, height: 664 }) // Safari with its bars
  await start(page)
  await fits(page)
  await files(page).setInputFiles(picture())
  await shown(chosen(page))
  await expect(page.getByRole('button', { name: 'Save look' })).toBeInViewport({ ratio: 1 })
  await expect(chosen(page)).toBeInViewport({ ratio: 1 })
  await fits(page)
})

test('nothing is cut off on narrow phones, with a tall or a wide photo, one or several', async ({ page }) => {
  await start(page)
  await fitsNarrow(page)
  await files(page).setInputFiles(picture())
  await shown(chosen(page))
  await fitsNarrow(page)
  await page.getByRole('button', { name: 'Remove photo' }).click()
  await files(page).setInputFiles(picture(undefined, undefined, 800, 600))
  await shown(chosen(page))
  await fitsNarrow(page)
  await files(page).setInputFiles([picture(), picture()])
  await expect(page.getByAltText('Photo 3 of 3')).toBeVisible()
  await fitsNarrow(page)
  await apart(page).click()
  await fitsNarrow(page)
})

test('several photos become a look each, with the day of each photo', async ({ page }) => {
  await start(page)
  const today = await page.evaluate(async () => (await import('./journal/edit.mjs')).today()), day = i => page.getByLabel('Date of photo ' + i)
  await files(page).setInputFiles([await jpeg(page, { day: '2024-06-09' }), await jpeg(page, { day: '2024-06-10' }), picture()])
  // Photos from different days are most likely different looks. One tap changes it.
  await expect(page.getByRole('button', { name: 'Save 3 looks' })).toBeEnabled()
  await expect(apart(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(day(1)).toHaveValue('2024-06-09')
  await expect(day(2)).toHaveValue('2024-06-10')
  await expect(day(3)).toHaveValue(today)
  await expect(page.getByText('No date in the photo')).toHaveCount(1)
  await expect(page.getByLabel('Date', { exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Save and ask' })).toBeHidden()
  await day(3).fill('2024-06-11')
  await together(page).click()
  await expect(together(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Save look' })).toBeVisible()
  await apart(page).click()
  await expect(day(3)).toHaveValue('2024-06-11')
  await page.getByLabel('Note for all').fill('Paris')

  // The choice and the days survive a refresh.
  await expect.poll(async () => (await stored(page))[0]).toBe(1)
  await page.waitForTimeout(600)
  page.on('dialog', dialog => dialog.accept())
  await page.reload()
  await expect(page.getByText('Unfinished looks')).toBeVisible()
  await expect(day(1)).toHaveValue('2024-06-09')
  await expect(day(3)).toHaveValue('2024-06-11')
  // Of the file, only the picture is kept: no place, no time, no camera.
  const file = [...(await jpeg(page, { day: '2024-06-09' })).buffer]
  expect(await page.evaluate(async bytes => {
    const { preparePhoto } = await import('./photo.mjs'), has = async blob => new TextDecoder('latin1').decode(await blob.arrayBuffer()).includes('Exif')
    const source = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
    return [await has(source), await has((await preparePhoto(source)).blob)]
  }, file)).toEqual([true, false])
  await page.getByRole('button', { name: 'Remove photo 2' }).click()
  await day(2).fill('')
  await page.getByRole('button', { name: 'Save 2 looks' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose a date.')
  await day(2).fill('2024-06-12')
  await page.getByRole('button', { name: 'Save 2 looks' }).click()
  await expect(heading(page, 'Journal')).toBeVisible()
  await expect(page.getByText('2 looks saved')).toBeVisible()
  for (const name of [/Jun 9, 2024\. Paris/, /Jun 12, 2024\. Paris/]) await expect(page.getByRole('button', { name })).toBeVisible()
  await expect(page.locator('.look')).toHaveCount(2)
  await expect.poll(() => stored(page)).toEqual([0, 2])
})
test('photos chosen after a refresh are still a look each, unless the day was chosen', async ({ page }) => {
  await createJournal(page)
  const add = async (...days) => page.getByLabel('Photo', { exact: true }).setInputFiles(await Promise.all(days.map(day => jpeg(page, { day }))))
  const back = async () => { await page.waitForTimeout(600); await page.reload(); await expect(page.getByText('Unfinished look')).toBeVisible() }
  page.on('dialog', dialog => dialog.accept())
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await add('2024-06-09')
  await back()
  await add('2024-06-10', '2024-06-11')
  await expect(page.getByRole('button', { name: 'Save 3 looks' })).toBeEnabled()
  await expect(page.getByLabel('Date of photo 1')).toHaveValue('2024-06-09')
  // A day that the person chose means one look, as without a refresh.
  for (let left = 3; left > 1; left--) await page.getByRole('button', { name: 'Remove photo ' + left }).click()
  await page.getByLabel('Date', { exact: true }).fill('2024-06-20')
  await back()
  await add('2024-06-10')
  await expect(page.getByRole('button', { name: 'Save look' })).toBeEnabled()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2024-06-20')
})

test('separate looks that another tab saves are finished here too', async ({ page, context }) => {
  await start(page)
  await files(page).setInputFiles([picture(), picture([10, 90, 60])])
  await apart(page).click()
  await page.getByLabel('Date of photo 2').fill('2024-06-09')
  await page.waitForTimeout(600) // The draft is written.
  await expect.poll(async () => (await stored(page))[0]).toBe(1)
  const other = await context.newPage()
  await other.goto('/')
  await unlock(other)
  await tab(other, 'Journal').click()
  await other.getByRole('button', { name: 'Continue' }).click()
  await expect(other.getByLabel('Date of photo 2')).toHaveValue('2024-06-09')
  await other.getByRole('button', { name: 'Save 2 looks' }).click()
  await expect(page.getByText('These looks were saved in another tab.')).toBeVisible()
  await expect(page.getByAltText(/^Photo/)).toHaveCount(0)
  await tab(page, 'Journal').click()
  await expect(page.locator('.look')).toHaveCount(2)
})
test('photos without a date are one look until the person says otherwise', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles([picture(), picture([10, 90, 60])])
  await expect(page.getByText('No date in the photos')).toBeVisible()
  await expect(together(page)).toHaveAttribute('aria-pressed', 'true')
  await apart(page).click()
  await page.getByLabel('Date of photo 1').fill('2024-06-09')
  // The last one left keeps the day that was chosen for it.
  await page.getByRole('button', { name: 'Remove photo 2' }).click()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2024-06-09')
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(heading(page, 'Sunday, June 9, 2024')).toBeVisible()
})

test('takes the date from the photo, says so, and leaves a chosen date alone', async ({ page }) => {
  await start(page)
  const date = page.getByLabel('Date', { exact: true })
  await files(page).setInputFiles(await jpeg(page, { day: '2024-06-09' }))
  await expect(date).toHaveValue('2024-06-09')
  await files(page).setInputFiles(await jpeg(page, { day: '2024-06-10' }))
  await expect(page.getByLabel('Date of photo 2')).toHaveValue('2024-06-10')
  await page.getByRole('button', { name: 'Remove photo 1' }).click()
  await expect(date).toHaveValue('2024-06-10')
  await date.fill('2024-07-01')
  await files(page).setInputFiles(await jpeg(page, { day: '2024-06-09' }))
  await expect(page.getByAltText('Photo 2 of 2')).toBeVisible()
  await expect(date).toHaveValue('2024-07-01')
  await date.fill('2030-01-01')
  await expect(page.getByText('This day is in the future.')).toBeVisible()
  await date.fill('')
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose a date.')
})

test('a photo without a date gets today, and a turned photo stands upright', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(await jpeg(page, { turned: true }))
  await shown(chosen(page))
  expect(await chosen(page).evaluate(node => [node.naturalWidth, node.naturalHeight])).toEqual([40, 80])
  // Turned right: what was on the left is now at the top.
  expect(await chosen(page).evaluate(node => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 80 }), context = canvas.getContext('2d')
    context.drawImage(node, 0, 0)
    return [...context.getImageData(20, 10, 1, 1).data].slice(0, 3).map(value => value > 128)
  })).toEqual([true, false, false])
  const today = await page.evaluate(() => { const now = new Date(); return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-') })
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(today)
})

test('several photos: good ones stay, broken and extra ones are named', async ({ page }) => {
  await start(page)
  const broken = { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) }
  await files(page).setInputFiles([picture(), broken, picture([120, 40, 40])])
  await expect(page.getByRole('alert')).toHaveText('One photo could not be opened. The others are here.')
  await expect(page.getByAltText('Photo 2 of 2')).toBeVisible()
  await files(page).setInputFiles(Array.from({ length: 8 }, () => picture(undefined, undefined, 60, 80)))
  await expect(page.getByRole('alert')).toHaveText('A look can hold 8 photos. 2 were left out.')
  await expect(page.getByAltText('Photo 8 of 8')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Add another photo' })).toBeHidden()
  await fits(page)
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(saved(page)).toBeVisible()
  await expect(page.locator('main img')).toHaveCount(8)
})

test('says what to do with a HEIC photo that this browser cannot open', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles({ name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('\0\0\0\x18ftypheic\0\0\0\0heicmif1', 'latin1') })
  await expect(page.getByRole('alert')).toContainText('cannot open HEIC photos')
})

test('a very large photo is made smaller', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(picture(undefined, undefined, 6000, 8000))
  await shown(chosen(page))
  expect(await chosen(page).evaluate(node => [node.naturalWidth, node.naturalHeight])).toEqual([1920, 2560])
})

test('Save says that it waits for a photo', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(picture())
  await expect(page.getByRole('button', { name: 'Save look' })).toBeEnabled()
  // The next photo takes until the test lets it go.
  await page.evaluate(() => {
    const { createImageBitmap } = globalThis, gate = new Promise(done => { globalThis.letGo = done })
    globalThis.createImageBitmap = async (...input) => { await gate; return createImageBitmap(...input) }
  })
  await files(page).setInputFiles(picture())
  await expect(page.getByRole('button', { name: 'Preparing…' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save look' })).toHaveCount(0)
  await page.evaluate(() => globalThis.letGo())
  await expect(page.getByRole('button', { name: 'Save look' })).toBeEnabled()
})

test('takes a photo and turns the camera off', async ({ page }) => {
  // A drawn picture instead of a real camera.
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 640 }), context = canvas.getContext('2d')
      const timer = setInterval(() => { context.fillStyle = '#2f5c78'; context.fillRect(0, 0, 480, 640) }, 30)
      const stream = canvas.captureStream(30)
      globalThis.track = stream.getVideoTracks()[0]
      globalThis.track.addEventListener('ended', () => clearInterval(timer))
      return stream
    }
  })
  const camera = () => page.evaluate(() => globalThis.track.readyState)
  await start(page)
  await page.getByRole('button', { name: 'Take a photo' }).click()
  const shutter = page.getByRole('button', { name: 'Take photo', exact: true })
  await expect(shutter).toBeEnabled()
  await shutter.press('Enter')
  await shown(chosen(page))
  expect(await chosen(page).evaluate(node => [node.naturalWidth, node.naturalHeight])).toEqual([480, 640])
  expect(await camera()).toBe('ended')
  await page.getByRole('button', { name: 'Add another photo' }).click()
  await page.getByRole('button', { name: 'Take a photo' }).click()
  await expect(shutter).toBeEnabled()
  expect(await camera()).toBe('live')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(camera).toBe('ended')
  await expect(chosen(page)).toBeVisible()
})

for (const [name, words] of [['NotAllowedError', 'Allow the camera'], ['NotFoundError', 'There is no camera here']]) {
  test('camera refused with ' + name + ': says so and leads to choosing', async ({ page }) => {
    await page.addInitScript(name => { MediaDevices.prototype.getUserMedia = async () => { throw new DOMException('', name) } }, name)
    await start(page)
    await page.getByRole('button', { name: 'Take a photo' }).click()
    await expect(page.getByRole('alert')).toContainText(words)
    await expect(page.getByRole('button', { name: 'Choose photos' })).toBeFocused()
    await files(page).setInputFiles(picture())
    await expect(chosen(page)).toBeVisible()
    await expect(page.getByRole('alert')).toBeHidden()
  })
}

test('a full device: nothing is saved, and the look is still there to try again', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(picture())
  await page.getByLabel('Note').fill('Linen shirt')
  await page.evaluate(() => {
    globalThis.put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function () { this.transaction.abort(); throw new DOMException('Full', 'QuotaExceededError') }
  })
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Note')).toHaveValue('Linen shirt')
  await expect(chosen(page)).toBeVisible()
  expect((await stored(page))[1]).toBe(0)
  await page.evaluate(() => { IDBObjectStore.prototype.put = globalThis.put })
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByText('Linen shirt')).toBeVisible()
  await expect.poll(() => stored(page)).toEqual([0, 1])
})

test('warns at the storage limit and still saves', async ({ page }) => {
  await createJournal(page)
  await addLook(page, { note: 'First' })
  // There is no control for the limit yet. A large file stands for many photos.
  await page.evaluate(async PASSWORD => {
    const [{ unlock }, { createStore }, { setPreference }] = await Promise.all(['./vault/vault.mjs', './journal/store.mjs', './journal/edit.mjs'].map(path => import(path)))
    const vault = await unlock(PASSWORD)
    await createStore(vault).update((journal, clock) => setPreference(journal, clock, 'storageLimit', 100))
    vault.close()
    const db = await new Promise(resolve => { const open = indexedDB.open('lookleaf-vault'); open.onsuccess = () => resolve(open.result) })
    const tx = db.transaction(['photos'], 'readwrite'), photos = tx.objectStore('photos'), keys = photos.getAllKeys()
    keys.onsuccess = () => photos.put(new Blob([new Uint8Array(101e6)]), keys.result.find(key => key.includes('/look/')).replace('/look/', '/draft/chat/'))
    await new Promise(resolve => { tx.oncomplete = resolve })
    db.close()
  }, PASSWORD)
  await page.reload()
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await expect(page.getByText('Your journal is over your limit of 100 MB. You can still save.')).toBeVisible()
  await fits(page)
  await files(page).setInputFiles(picture())
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(saved(page)).toBeVisible()
  await expect.poll(async () => (await stored(page))[1]).toBe(2)
})

test('Save and ask keeps the look and opens Chat with it', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(picture())
  await expect(chosen(page)).toBeVisible()
  await page.getByRole('button', { name: 'Ask AI' }).click()
  await expect(page.getByText('Nothing goes to AI until you tap Ask in Chat.')).toBeInViewport({ ratio: 1 })
  for (const name of ['Save and ask', 'Just ask', 'Save look']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Save and ask' }).dblclick()
  await expect(asked(page)).toHaveCount(1)
  await expect.poll(async () => (await stored(page))[1]).toBe(1)
  await page.getByRole('button', { name: 'Remove the photo' }).click()
  await tab(page, 'Journal').click()
  await page.locator('.look').click()
  await page.getByRole('button', { name: 'Ask AI' }).click()
  await expect(asked(page)).toHaveCount(1)
})
test('Just ask hands the photos over and saves no look', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles([picture(), picture([10, 90, 60])])
  await expect(page.getByAltText('Photo 2 of 2')).toBeVisible()
  await page.getByRole('button', { name: 'Ask AI' }).click()
  await page.getByRole('button', { name: 'Just ask' }).click()
  await expect(asked(page)).toHaveCount(2)
  await expect.poll(() => stored(page)).toEqual([1, 0]) // the unfinished question
})
test('Just ask keeps a note that was written as an unfinished look', async ({ page }) => {
  await start(page)
  await files(page).setInputFiles(picture())
  await expect(chosen(page)).toBeVisible()
  await page.getByLabel('Note').fill('For the wedding')
  await page.getByRole('button', { name: 'Ask AI' }).click()
  await page.getByRole('button', { name: 'Just ask' }).click()
  await expect(asked(page)).toHaveCount(1)
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Note')).toHaveValue('For the wedding')
  await expect(chosen(page)).toBeVisible()
})

test('adds a look with the keyboard alone', async ({ page }) => {
  const waiting = page.waitForEvent('filechooser') // Listen well before the key press.
  await createJournal(page)
  await page.getByRole('button', { name: 'Add a look', exact: true }).press('Enter')
  await page.keyboard.press('Tab') // Cancel comes after the heading.
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Take a photo' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Choose photos' })).toBeFocused()
  await page.keyboard.press('Enter')
  await (await waiting).setFiles([picture(), picture([90, 20, 20])])
  await expect(page.getByAltText('Photo 2 of 2')).toBeVisible()
  await page.getByRole('button', { name: 'Remove photo 1' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Remove photo', exact: true })).toBeFocused()
  await page.getByLabel('Note').focus()
  await page.keyboard.type('Typed')
  for (const name of ['Save look', 'Ask AI']) {
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name })).toBeFocused()
  }
  await page.getByRole('button', { name: 'Save look' }).focus()
  await page.keyboard.press('Enter')
  await expect(saved(page)).toBeVisible()
  await expect(page.getByText('Typed')).toBeVisible()
})

test('four photos from four days become four looks, also from a day in the calendar', async ({ page }) => {
  await createJournal(page)
  await tab(page, 'Journal').click()
  const days = ['2024-06-03', '2024-06-05', '2024-06-08', '2024-06-09']
  const choosing = async () => {
    await expect(page.getByText('Choose photos from several days, and each becomes its own look.')).toBeInViewport()
    await files(page).setInputFiles(await Promise.all(days.map(day => jpeg(page, { day }))))
    await expect(page.getByRole('button', { name: 'Save 4 looks' })).toBeEnabled()
    await expect(page.getByText('Choose photos from several days')).toBeHidden()
    for (const [i, day] of days.entries()) await expect(page.getByLabel('Date of photo ' + (i + 1))).toHaveValue(day)
  }
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await page.locator('[data-date$="-02"]').click()
  await choosing()
  // Nothing else to do.
  await page.getByRole('button', { name: 'Save 4 looks' }).click()
  await expect(page.getByText('4 looks saved')).toBeVisible()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  for (const day of [3, 5, 8, 9]) await expect(page.getByRole('button', { name: new RegExp('Jun ' + day + ', 2024') })).toHaveCount(1)
  await page.getByRole('button', { name: 'Add a look', exact: true }).click()
  await choosing()
})

test('one photo from the calendar has the day that was tapped, whatever the photo says', async ({ page }) => {
  await createJournal(page)
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()
  const place = page.locator('[data-date$="-02"]'), date = await place.getAttribute('data-date')
  await place.click()
  await files(page).setInputFiles(await jpeg(page, { day: '2024-06-03' }))
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(date)
  await page.getByRole('button', { name: 'Remove photo' }).click()
  await files(page).setInputFiles(picture())
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(date)
  await expect(page.getByText('No date in the photo')).toBeHidden()
})

test('the day and the note are in view with the photo, while adding and while editing', async ({ page }) => {
  await start(page)
  const visible = async (...parts) => {
    for (const [width, height] of [[375, 812], [390, 844], [1280, 800]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => scrollTo(0, 0))
      const end = height - (width < 768 ? (await page.locator('#tabs').boundingBox()).height : 0), save = await page.locator('.actions').boundingBox()
      for (const part of parts) {
        const box = await part.boundingBox()
        expect(box.y, width + ' px').toBeGreaterThanOrEqual(0)
        expect(box.y + box.height, width + ' px').toBeLessThanOrEqual(width < 768 ? save.y + 1 : end)
      }
      expect(save.y + save.height).toBeLessThanOrEqual(end + 1)
      await fits(page)
    }
  }
  const date = page.getByLabel('Date', { exact: true }), note = page.getByLabel('Note')
  await files(page).setInputFiles(picture(undefined, undefined, 900, 1200))
  await shown(chosen(page))
  await visible(date, note, chosen(page))
  await page.getByRole('button', { name: 'Remove photo' }).click()
  await files(page).setInputFiles(picture(undefined, undefined, 900, 1950)) // a tall screenshot
  await shown(chosen(page))
  await visible(date, note, chosen(page))
  await files(page).setInputFiles(picture(undefined, undefined, 900, 1200))
  await expect(page.getByAltText('Photo 2 of 2')).toBeAttached()
  await visible(date, note)
  await page.getByRole('button', { name: 'Remove photo 2' }).click()
  await page.getByRole('button', { name: 'Save look' }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await visible(date, page.getByLabel('Note', { exact: true }))
})
