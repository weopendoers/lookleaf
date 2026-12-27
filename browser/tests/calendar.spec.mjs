import { test, expect } from '@playwright/test'
import { fits, fitsNarrow, heading, picture, shown, tab, unlock } from './helpers.mjs'
import { openWith } from './looks.mjs'

const NOW = '2026-12-15T10:00:00'
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(NOW)))

const day = (page, date) => page.locator('[data-date="' + date + '"]')
const month = (page, name) => expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
// With a fixed clock the page does not know a refresh, so it asks for the password.
const button = (page, name) => page.getByRole('button', { name, exact: true })
const full = (month, count) => Array.from({ length: count }, (_, i) => ({ date: month + '-' + String(i + 1).padStart(2, '0'), note: 'Day ' + (i + 1) }))
// The photos in memory, from the start of the page.
const countPhotos = page => page.addInitScript(() => {
  const open = globalThis.openPhotos = new Set(), { createObjectURL, revokeObjectURL } = URL
  URL.createObjectURL = blob => { const url = createObjectURL.call(URL, blob); open.add(url); return url }
  URL.revokeObjectURL = url => { open.delete(url); revokeObjectURL.call(URL, url) }
})
const inMemory = page => page.evaluate(() => globalThis.openPhotos.size)

test('a month with 31 looks shows each photo, and lets them go with the month', async ({ page }) => {
  await countPhotos(page)
  await openWith(page, [...full('2026-10', 31), { date: '2026-12-02' }], '/', 'calendar')
  await month(page, 'December 2026')
  await button(page, 'Previous month').click()
  await month(page, 'November 2026')
  await expect(page.getByText('Go to December 2026')).toBeVisible()
  await expect.poll(() => inMemory(page)).toBe(0)
  await button(page, 'Previous month').click()
  await expect(page.locator('.day img')).toHaveCount(31)
  for (const image of [page.locator('.day img').first(), page.locator('.day img').last()]) await shown(image)
  await expect.poll(() => page.locator('.day img').evaluateAll(images => Math.max(...images.map(image => image.naturalWidth)))).toBeLessThanOrEqual(640)
  await fits(page)
  await fitsNarrow(page)
  // Edge to edge on a phone, and every day is large enough to tap.
  const { width, height, x } = await day(page, '2026-10-04').boundingBox()
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
  if (test.info().project.name === 'phone') expect(x % 56).toBeLessThan(1)
  await button(page, 'Back to today').click()
  await month(page, 'December 2026')
  await expect.poll(() => inMemory(page)).toBe(1)
  await expect(button(page, 'Back to today')).toBeHidden()
})

test('today and an empty past day add a look for that day, a later day does not', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02', note: 'Office' }], '/', 'calendar')
  await expect(day(page, '2026-12-15')).toHaveAccessibleName('Tuesday, December 15, 2026. Today. Add a look')
  await expect(day(page, '2026-12-15')).toHaveAttribute('aria-current', 'date')
  await expect(day(page, '2026-12-16')).toHaveAttribute('aria-disabled', 'true')
  await day(page, '2026-12-16').click({ force: true })
  await month(page, 'December 2026')
  await day(page, '2026-12-15').click()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-15')
  await page.goBack()
  await day(page, '2026-12-09').click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(page.getByAltText('The photo you chose')).toBeVisible()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-09') // Also after the photo is there.
  await button(page, 'Save look').click()
  await expect(heading(page, 'Wednesday, December 9, 2026')).toBeVisible()
  await tab(page, 'Journal').click()
  await expect(day(page, '2026-12-09')).toHaveAccessibleName('Wednesday, December 9, 2026. 1 look')
  await shown(day(page, '2026-12-09').locator('img'))
})

test('a day with several looks shows its favorite and opens all of them', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02', note: 'Morning', liked: true }, { date: '2026-12-02', note: 'Evening' }, { date: '2026-12-03', note: 'Only one', ai: true }], '/', 'calendar')
  await expect(day(page, '2026-12-02')).toHaveAccessibleName('Wednesday, December 2, 2026. 2 looks. Favorite. Morning')
  await expect(day(page, '2026-12-02')).toContainText('+1')
  await expect(day(page, '2026-12-02').locator('.i-heart')).toBeVisible()
  await expect(day(page, '2026-12-03')).toHaveAccessibleName('Thursday, December 3, 2026. 1 look. Made by AI. Only one')
  await day(page, '2026-12-02').click()
  await expect(heading(page, 'Wednesday, December 2, 2026')).toBeVisible()
  await expect(page.locator('.look')).toHaveCount(2)
  await fitsNarrow(page)
  await page.getByRole('button', { name: /Evening/ }).click()
  await expect(page.getByText('Evening')).toBeVisible()
  await page.goBack()
  await page.goBack()
  await day(page, '2026-12-03').click()
  await expect(page.getByText('Only one')).toBeVisible()
})

test('the keyboard moves through days and months, and only one day is a tab stop', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02', note: 'Office' }, { date: '2026-10-31', note: 'Autumn' }], '/', 'calendar')
  await expect(page.locator('.day[tabindex="0"]')).toHaveCount(1)
  await day(page, '2026-12-15').focus()
  for (const [key, date] of [['ArrowLeft', '2026-12-14'], ['ArrowUp', '2026-12-07'], ['ArrowDown', '2026-12-14'], ['ArrowRight', '2026-12-15'], ['PageUp', '2026-11-15'], ['PageUp', '2026-10-15'],
    ['End', '2026-10-17'], ['ArrowDown', '2026-10-24'], ['ArrowDown', '2026-10-31'], ['ArrowRight', '2026-11-01'], ['ArrowLeft', '2026-10-31']]) {
    await page.keyboard.press(key)
    await expect(day(page, date), key).toBeFocused()
  }
  await month(page, 'October 2026')
  await expect(page.locator('.day[tabindex="0"]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Autumn')).toBeVisible()
  await page.goBack()
  await month(page, 'October 2026') // The same month after Back.
  // Nothing after the last month with today or a look.
  await button(page, 'Back to today').click()
  await expect(button(page, 'Next month')).toHaveAttribute('aria-disabled', 'true')
  await day(page, '2026-12-31').focus()
  await page.keyboard.press('ArrowRight')
  await expect(day(page, '2026-12-31')).toBeFocused()
  await expect(page.getByRole('grid', { name: 'Calendar' }).getByRole('columnheader')).toHaveCount(7)
})

test('a swipe changes the month, a scroll and a tap do not', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone')
  await openWith(page, [{ date: '2026-12-02', note: 'Office' }], '/', 'calendar')
  const drag = (x1, y1, x2, y2) => page.locator('.calendar').evaluate((node, [x1, y1, x2, y2]) => {
    const touch = (x, y) => new Touch({ identifier: 1, target: node, clientX: x, clientY: y })
    node.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(x1, y1)], changedTouches: [touch(x1, y1)] }))
    node.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(x2, y2)] }))
  }, [x1, y1, x2, y2])
  await drag(200, 500, 210, 300)
  await drag(5, 500, 200, 500) // From the edge, the phone goes back.
  await month(page, 'December 2026')
  await drag(100, 500, 220, 510)
  await month(page, 'November 2026')
  await drag(220, 500, 100, 510)
  await month(page, 'December 2026')
})

test('remembers the view on this device, and a locked journal shows no photo', async ({ page }) => {
  const kept = () => page.waitForTimeout(500) // The view is encrypted and saved after it is shown.
  await openWith(page, [{ date: '2026-12-02', note: 'Office' }], '/', 'calendar')
  await shown(day(page, '2026-12-02').locator('img'))
  await button(page, 'List').click()
  await expect(heading(page, 'Journal')).toBeVisible()
  await kept()
  await page.reload()
  await unlock(page)
  await tab(page, 'Journal').click()
  await expect(page.locator('.look')).toHaveCount(1)
  await button(page, 'Calendar').click()
  await kept()
  await page.reload()
  await unlock(page)
  await tab(page, 'Journal').click()
  await month(page, 'December 2026')
  await shown(day(page, '2026-12-02').locator('img'))
  await page.evaluate(() => { // Every photo that is drawn from now on.
    globalThis.seen = 0
    new MutationObserver(() => { globalThis.seen += document.querySelectorAll('.day, img[src^="blob:"]').length }).observe(document.body, { childList: true, subtree: true, attributes: true })
  })
  await button(page, 'Settings').first().click()
  await button(page, 'Lock now').click()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await page.evaluate(() => { globalThis.seen = 0 })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => globalThis.seen + document.querySelectorAll('.day, img[src^="blob:"]').length)).toBe(0)
  await unlock(page)
  await tab(page, 'Journal').click()
  await month(page, 'December 2026')
})

test('the first month invites, and a new day begins while the calendar is open', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T23:59:30'))
  await openWith(page, [], '/', 'calendar')
  await expect(page.getByText('No looks yet.')).toBeVisible()
  await expect(button(page, 'Add a look')).toHaveCount(1)
  await fitsNarrow(page)
  await page.clock.setFixedTime(new Date('2027-01-01T00:00:30'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(button(page, 'Next month')).toHaveAttribute('aria-disabled', 'false')
  await button(page, 'Next month').click()
  await month(page, 'January 2027')
  await expect(day(page, '2027-01-01')).toHaveAttribute('aria-current', 'date')
})

test('the name of the month leads to other months, and a search returns to the calendar', async ({ page }) => {
  await openWith(page, [...full('2026-10', 6), { date: '2024-02-29', note: 'Leap day' }, { date: '2026-12-02' }], '/', 'calendar')
  const name = page.getByRole('heading', { level: 1 }).getByRole('button')
  await name.click()
  await page.getByRole('button', { name: 'February 2024, 1 look' }).click()
  await month(page, 'February 2024')
  await expect(name).toBeFocused()
  await expect(day(page, '2024-02-29')).toHaveAccessibleName('Thursday, February 29, 2024. 1 look. Leap day')
  // The longest name fits next to the arrows.
  for (let i = 0; i < 5; i++) await button(page, 'Previous month').click()
  await month(page, 'September 2023')
  await fitsNarrow(page)
  for (let i = 0; i < 5; i++) await button(page, 'Next month').click()
  await button(page, 'Search').click()
  await expect(page.getByLabel('Search notes and dates')).toBeFocused()
  await expect(page.locator('.day')).toHaveCount(0)
  await page.getByLabel('Search notes and dates').fill('leap')
  await expect(page.locator('.look')).toHaveCount(1)
  await fitsNarrow(page)
  await button(page, 'Close search').click()
  await month(page, 'February 2024')
  await expect(button(page, 'Search')).toBeFocused()
})

test('several years of looks open quickly', async ({ page }) => {
  const looks = Array.from({ length: 1100 }, (_, i) => ({ date: new Date(Date.UTC(2026, 11, 14 - i)).toISOString().slice(0, 10), note: 'Look ' + i }))
  test.slow()
  await openWith(page, looks, '/', 'calendar')
  await month(page, 'December 2026')
  // Timed here, because the clock of the page stands still.
  const start = Date.now()
  await page.evaluate(() => { for (let i = 0; i < 24; i++) document.querySelector('[aria-label="Previous month"]').click() })
  const time = Date.now() - start
  await month(page, 'December 2024')
  expect(time / 24).toBeLessThan(100)
  await shown(page.locator('.day img').first())
  await expect(page.locator('.day img')).toHaveCount(31)
})

test('on a laptop all six weeks fit, with the edges of the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await openWith(page, [...full('2026-08', 31), { date: '2026-09-02' }], '/', 'calendar')
  while (!(await page.getByRole('heading', { level: 1 }).textContent()).startsWith('August')) await button(page, 'Previous month').click()
  await expect(page.locator('.week')).toHaveCount(7)
  const box = selector => page.locator(selector).boundingBox(), calendar = await box('.calendar'), gear = await box('.gear'), logo = await box('.brand')
  expect(calendar.y + calendar.height).toBeLessThanOrEqual(720)
  // The icon of the settings ends where its button does, less its own margin.
  expect(Math.abs(calendar.x + calendar.width - (gear.x + gear.width - 9.6))).toBeLessThan(1)
  expect(Math.abs((await box('.month-head')).x - logo.x)).toBeLessThan(1)
  await button(page, 'Next month').click()
  await month(page, 'September 2026')
  const head = await box('.month-head')
  expect(await page.locator('.month-head h1 button').evaluate(node => node.getBoundingClientRect().right)).toBeLessThanOrEqual(head.x + head.width + 0.5)
  await fits(page)
})

test('the tapped day stays after Discard, and an unfinished look for another day names its day', async ({ page, context }) => {
  await openWith(page, [{ date: '2026-12-02', note: 'Office' }], '/', 'calendar')
  await day(page, '2026-12-09').click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-09')
  await page.waitForTimeout(600) // The draft is written.
  await page.close()
  // Later, in a new window.
  const next = await context.newPage(), date = next.getByLabel('Date', { exact: true })
  await next.clock.setFixedTime(new Date(NOW))
  await next.goto('/')
  await unlock(next)
  await tab(next, 'Journal').click()
  await day(next, '2026-12-09').click()
  await expect(next.getByText('Unfinished look')).toBeVisible()
  await next.reload()
  await unlock(next)
  await expect(date).toHaveValue('2026-12-09')
  await next.close()

  const last = await context.newPage(), lastDate = last.getByLabel('Date', { exact: true })
  await last.clock.setFixedTime(new Date(NOW))
  await last.goto('/')
  await unlock(last)
  await tab(last, 'Journal').click()
  await day(last, '2026-12-05').click()
  await expect(last.getByRole('status').filter({ hasText: 'Unfinished look for December 9, 2026' })).toBeVisible()
  await expect(lastDate).toHaveValue('2026-12-09')
  await fitsNarrow(last)
  await button(last, 'Discard').click()
  await button(last, 'Discard look').click()
  await expect(last.getByText('Unfinished look')).toBeHidden()
  await last.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(lastDate).toHaveValue('2026-12-05')
  await button(last, 'Save look').click()
  await expect(heading(last, 'Saturday, December 5, 2026')).toBeVisible()
})

test('a new device opens on the month of its newest look, once', async ({ page }) => {
  await openWith(page, [{ date: '2026-10-05', note: 'Autumn' }, { date: '2026-08-05', note: 'Summer' }], '/', 'calendar')
  await month(page, 'October 2026')
  await shown(day(page, '2026-10-05').locator('img'))
  await page.waitForTimeout(500) // It is remembered that this device has shown it.
  await page.reload()
  await unlock(page)
  await tab(page, 'Journal').click()
  // Later the calendar opens with today, and the way back stands above it.
  await month(page, 'December 2026')
  const way = button(page, 'Go to October 2026'), calendar = page.getByRole('grid', { name: 'Calendar' })
  await expect(way).toBeInViewport()
  const [above, below] = [await way.boundingBox(), await calendar.boundingBox()]
  expect(above.y + above.height).toBeLessThanOrEqual(below.y)
  await fitsNarrow(page)
  await way.click()
  await month(page, 'October 2026')
  await button(page, 'Next month').click()
  await month(page, 'November 2026') // Nobody is sent away from a month they chose.
})

test('large text keeps the name of the month in one line', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02', liked: true }, { date: '2026-12-02' }, { date: '2026-09-02' }], '/', 'calendar')
  await page.setViewportSize({ width: 320, height: 568 })
  // With ordinary text the arrows stay where they are from month to month.
  const arrow = async () => (await button(page, 'Previous month').boundingBox()).y, places = [await arrow()]
  for (let i = 0; i < 3; i++) { await button(page, 'Previous month').click(); places.push(await arrow()) }
  await month(page, 'September 2026')
  expect(new Set(places).size).toBe(1)
  await button(page, 'Back to today').click()
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  for (const [name, steps] of [['December 2026', 0], ['September 2026', 3]]) {
    for (let i = 0; i < steps; i++) { await button(page, 'Previous month').click(); await fits(page) } // also with “Go to …” in an empty month
    await month(page, name)
    const lines = await page.locator('h1').evaluate(node => { // the name alone, without the year
      const text = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode(), range = document.createRange()
      range.selectNodeContents(text)
      return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
    })
    expect(lines, name).toBe(1)
    await fits(page)
  }
})

test('a day shows its number, heart and count in full on a narrow phone', async ({ page }) => {
  const several = (date, count) => Array.from({ length: count }, (_, i) => ({ date, liked: !i }))
  await openWith(page, [...several('2026-12-10', 2), ...several('2026-12-12', 12), { date: '2026-12-13', liked: true, ai: true }, { date: '2026-12-13', ai: true }], '/', 'calendar')
  const cut = () => page.locator('.day:has(img)').evaluateAll(cells => cells.flatMap(cell => {
    const box = cell.getBoundingClientRect(), mark = cell.querySelector('.notch:not(.accent)')
    return [mark, ...mark.children].filter(node => {
      const { left, right, top, bottom } = node.getBoundingClientRect()
      return left < box.left - 0.5 || right > box.right + 0.5 || top < box.top - 0.5 || bottom > box.bottom + 0.5
    }).map(node => cell.dataset.date + ' ' + node.textContent)
  }))
  const before = page.viewportSize()
  if (before.width === 390) expect((await day(page, '2026-12-10').locator('.notch').boundingBox()).height).toBeLessThan(25) // In one line.
  for (const width of [320, 360, before.width]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await cut(), String(width)).toEqual([])
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  expect(await cut(), 'large text').toEqual([])
})

test('a day shows the head and most of the outfit', async ({ page }) => {
  await openWith(page, full('2026-12', 14), '/', 'calendar')
  await shown(page.locator('.day img').first())
  const size = page.viewportSize()
  for (const [width, height] of size.width < 600 ? [[320, 568], [size.width, size.height]] : [[800, 1000], [1024, 700], [size.width, size.height], [1600, 1000]]) {
    await page.setViewportSize({ width, height })
    // How much of the height of a photo is cut off, for an ordinary photo and for a tall one.
    const cuts = await page.locator('.day img').first().evaluate(image => {
      const cell = image.closest('.day').getBoundingClientRect(), box = image.getBoundingClientRect(), place = parseFloat(getComputedStyle(image).objectPosition.split(' ')[1]) / 100
      return [3 / 4, 9 / 16].map(ratio => {
        const high = Math.max(box.height, box.width / ratio), top = box.top + (box.height - high) * place
        return { top: (cell.top - top) / high, seen: (Math.min(cell.bottom, box.bottom) - Math.max(cell.top, top)) / high }
      })
    })
    for (const { top, seen } of cuts) {
      expect(top, width + ' px').toBeLessThan(0.06)
      expect(seen, width + ' px').toBeGreaterThan(0.7)
    }
    await fits(page)
  }
})

test('every empty day until today shows that a look can be added', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02' }], '/', 'calendar')
  const mark = date => day(page, date).evaluate(node => {
    const style = getComputedStyle(node, '::before')
    return style.content === 'none' ? 0 : parseFloat(style.width)
  })
  for (const date of ['2026-12-01', '2026-12-14']) expect(await mark(date), date).toBeGreaterThan(8)
  expect(await mark('2026-12-15')).toBeGreaterThan(await mark('2026-12-14')) // Today stands out.
  for (const date of ['2026-12-02', '2026-12-16']) expect(await mark(date), date).toBe(0)
  await day(page, '2026-12-05').click()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-05')
})

test('a new look has its small picture at once, and a slow one shows a quiet sign', async ({ page }) => {
  await openWith(page, [{ date: '2026-12-02' }], '/', 'calendar')
  await day(page, '2026-12-09').click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture(undefined, undefined, 900, 1200))
  await button(page, 'Save look').click()
  await expect(heading(page, 'Wednesday, December 9, 2026')).toBeVisible()
  // The small copies in this browser: one of the look before, one of this.
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lookleaf-vault')
    open.onsuccess = () => {
      const keys = open.result.transaction('photos').objectStore('photos').getAllKeys()
      keys.onsuccess = () => { open.result.close(); resolve(keys.result.filter(key => /small/.test(key)).length) }
    }
  }))).toBe(2)
  await tab(page, 'Journal').click()
  const image = day(page, '2026-12-09').locator('img'), sign = () => image.evaluate(node => {
    const { content, display, opacity } = getComputedStyle(node.closest('.picture'), '::before')
    return content !== 'none' && display !== 'none' && Number(opacity) > 0.2
  })
  await shown(image)
  expect(await sign()).toBe(false)
  await image.evaluate(node => node.removeAttribute('src')) // as while it loads
  await expect.poll(sign).toBe(true)
})

test('Add a look, both switches and the search are in reach, also after scrolling, and cover nothing', async ({ page }) => {
  await openWith(page, [...full('2026-12', 14), ...full('2026-11', 28)], '/', 'calendar')
  const add = button(page, 'Add a look'), phone = page.viewportSize().width < 600, sizes = phone ? [[320, 568], [390, 664]] : [[800, 1000], [1280, 800]]
  for (const view of ['Calendar', 'List']) for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await button(page, view).click()
    await page.evaluate(() => scrollTo(0, 0))
    for (const [name, on] of [['Calendar', view === 'Calendar'], ['List', view === 'List']]) {
      await expect(button(page, name)).toBeInViewport({ ratio: 1 })
      await expect(button(page, name)).toHaveAttribute('aria-pressed', String(on))
    }
    for (const name of ['Looks', 'Trends', 'Search']) await expect(button(page, name)).toBeInViewport({ ratio: 1 })
    await expect(add).toBeInViewport({ ratio: 1 })
    await fits(page)
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await expect(add).toBeInViewport({ ratio: 1 })
    // At the end the last day or look is free.
    await expect.poll(async () => {
      const last = await page.locator(view === 'List' ? '.look' : '.day').last().boundingBox(), bar = await page.locator('.add-bar').boundingBox()
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
      return last.y + last.height <= bar.y + 1 || last.x >= bar.x + bar.width
    }, view + ' ' + width).toBe(true)
  }
})

test('three weeks fit on a small phone together with the notice about the backup', async ({ page }) => {
  test.skip(page.viewportSize().width > 600, 'A laptop shows the whole month beside it.')
  await page.setViewportSize({ width: 390, height: 664 })
  await openWith(page, full('2026-12', 9), '/', 'calendar')
  const notice = page.getByText('Clearing browser data deletes your looks.'), week = page.locator('.week:not(.names)').nth(2)
  const free = async () => { const row = await week.boundingBox(), bar = await page.locator('.add-bar').boundingBox(); return bar.y - row.y - row.height }
  await expect(notice).toBeInViewport({ ratio: 1 })
  await expect(button(page, 'Make a backup')).toBeInViewport({ ratio: 1 })
  expect(await free()).toBeGreaterThanOrEqual(0)
  const before = await free()
  await button(page, 'Not now').click()
  await expect(notice).toBeHidden()
  expect(await free()).toBeGreaterThan(before + 40)
})
