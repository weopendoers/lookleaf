// What docs/design.md promises for every screen of the shell, the start and Settings.
import { expect, test } from '@playwright/test'
import { createJournal, fits, fitsNarrow, heading, openSettings, picture, tab } from './helpers.mjs'

const PAGES = [/About Me/, /OpenAI key/, /Space used/, /Back up/, /Change password/, /Version and updates/, /^Privacy/, /Install the app/, /Send feedback/]
// Controls people tap, with the label that belongs to a box or a circle.
const small = page => page.evaluate(() => [...document.querySelectorAll('button, summary, input:not([type=checkbox], [type=radio]), select, textarea, .check > label, .setting, .dots > label')]
  .filter(node => node.checkVisibility()).filter(node => node.getBoundingClientRect().height < 43.9).map(node => node.textContent || node.id))
const brightness = (page, name) => page.evaluate(name => {
  const [r, g, b] = getComputedStyle(document.documentElement)[name].match(/\d+/g).map(Number)
  return (r + g + b) / 765
}, name)

test('everything is large enough to tap and nothing is cut off', async ({ page }) => {
  await page.goto('/')
  await expect(heading(page, 'A leaf for every look.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'About' })).toBeInViewport({ ratio: 1 })
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
  await createJournal(page)
  await openSettings(page)
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
  for (const name of PAGES) {
    await openSettings(page, name)
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(2)
    expect(await small(page), String(name)).toEqual([])
    await fitsNarrow(page)
  }
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  expect(await small(page)).toEqual([])
  await fitsNarrow(page)
})

test('the logo is drawn, and dark mode follows the device', async ({ page }) => {
  await page.goto('/')
  const logo = page.locator('.brand img')
  await expect.poll(() => logo.evaluate(node => node.complete && node.naturalWidth)).toBeGreaterThan(0)
  expect(await brightness(page, 'backgroundColor')).toBeGreaterThan(0.9)
  expect(await brightness(page, 'color')).toBeLessThan(0.2)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(() => brightness(page, 'backgroundColor')).toBeLessThan(0.2)
  expect(await brightness(page, 'color')).toBeGreaterThan(0.9)
  await fits(page)
})

test('nothing moves for people who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await createJournal(page)
  await tab(page, 'Chat').click()
  await openSettings(page)
  await page.getByRole('button', { name: 'Delete journal' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().filter(item => item instanceof CSSAnimation).length)).toBe(0)
})

test('headlines use the font of the app, also offline and next to Chinese, and nothing comes from elsewhere', async ({ page, context }) => {
  const others = []
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(page.url()).origin && page.url() !== 'about:blank') others.push(request.url()) })
  const loaded = () => expect.poll(() => page.evaluate(() => [...document.fonts].map(font => font.family.replaceAll('"', '') + ' ' + font.status))).toEqual(['Bodoni Moda loaded'])
  await createJournal(page)
  await loaded()
  await openSettings(page, /Version and updates/)
  await expect(page.getByText('Up to date.')).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(heading(page, 'Version and updates')).toBeVisible()
  await loaded()
  await page.getByText('Font license').click()
  await expect(page.getByText('SIL OPEN FONT LICENSE Version 1.1')).toBeVisible()
  await fits(page)
  await context.setOffline(false)
  expect(others).toEqual([])
})

test('the start shows both buttons on a small phone, and the main one is never grey', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  // The look of the main button in every frame from the first one on.
  await page.addInitScript(() => {
    window.looks = new Set()
    const watch = () => {
      const node = document.querySelector('button.primary')
      if (node) {
        let opacity = 1
        for (let at = node; at; at = at.parentElement) opacity *= getComputedStyle(at).opacity
        window.looks.add(getComputedStyle(node).backgroundColor + ' ' + opacity)
      }
      requestAnimationFrame(watch)
    }
    watch()
  })
  await page.goto('/')
  for (const name of ['Start your journal', 'Open a backup', 'About']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('link', { name: 'by OpenDoers' })).toBeInViewport({ ratio: 1 })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => [...window.looks])).toEqual([await page.evaluate(() => getComputedStyle(document.body).color) + ' 1'])
  await fits(page)
  // On a larger phone the cover takes what is left, and the words end at the bottom.
  await page.setViewportSize({ width: 390, height: 844 })
  const low = await page.getByRole('button', { name: 'About' }).boundingBox()
  expect(low.y + low.height).toBeGreaterThan(800)
  const logo = await page.locator('.home img').boundingBox(), name = await page.locator('.home').boundingBox()
  expect(logo.x + logo.width).toBeLessThan(name.x + name.width / 2) // beside it
  expect(Math.abs(logo.y + logo.height / 2 - (name.y + name.height / 2))).toBeLessThan(logo.height / 2)
})

test('with a mouse the words change their color, without a box behind them', async ({ page }, info) => {
  await createJournal(page)
  const style = locator => locator.evaluate(node => { const { backgroundColor, color } = getComputedStyle(node); return [backgroundColor, color] })
  const accent = await page.evaluate(() => { const node = document.createElement('i'); node.style.color = 'var(--accent)'; document.body.append(node); const { color } = getComputedStyle(node); node.remove(); return color })
  const trends = page.getByRole('button', { name: 'Trends', exact: true })
  await trends.hover()
  await expect.poll(async () => (await style(trends))[0]).toBe('rgba(0, 0, 0, 0)')
  if (info.project.name === 'desktop') await expect.poll(async () => (await style(trends))[1]).toBe(accent)
  await tab(page, 'Chat').click()
  const idea = page.getByRole('button', { name: 'Show me an idea' }), before = await style(idea)
  await idea.hover()
  if (info.project.name === 'desktop') await expect.poll(async () => (await style(idea))[1]).toBe(accent)
  expect((await style(idea))[0]).toBe(before[0])
})

const OWNER = 'https://weopendoers.org/'
const credit = page => page.getByRole('link', { name: 'by OpenDoers (opens in a new tab)' })
const home = page => page.getByRole('link', { name: 'Lookleaf', exact: true })
// The website is outside of this test, so an empty page stands in for it.
const website = context => context.route(OWNER + '**', route => route.fulfill({ contentType: 'text/html', body: '<title>OpenDoers</title>' }))

test('the lockup is on every screen, with two targets apart from each other', async ({ page }) => {
  const check = async linked => {
    await expect(credit(page)).toHaveCount(1)
    await expect(credit(page)).toHaveAttribute('href', OWNER)
    await expect(credit(page)).toHaveAttribute('target', '_blank')
    await expect(credit(page)).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(home(page)).toHaveCount(linked ? 1 : 0)
    const before = page.viewportSize()
    for (const [width, size] of [[320, 100], [390, 100], [320, 200], [1280, 100]]) {
      await page.setViewportSize({ width, height: 800 })
      await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, size)
      const place = await page.evaluate(() => {
        const box = selector => { const { left, top, right, bottom } = document.querySelector(selector).getBoundingClientRect(); return { left, top, right, bottom } }
        return { name: box('.home'), logo: box('.home img'), credit: box('.credit'), brand: box('.brand'), wide: document.documentElement.clientWidth }
      })
      const at = `${width} px, ${size}%`
      expect(place.credit.bottom - place.credit.top, at).toBeGreaterThanOrEqual(24)
      expect(place.credit.top, at).toBeGreaterThanOrEqual(place.name.bottom)
      expect(place.logo.right <= place.credit.left || place.logo.bottom <= place.credit.top, at).toBe(true)
      for (const part of [place.name, place.logo, place.credit]) { expect(part.left, at).toBeGreaterThanOrEqual(0); expect(part.right, at).toBeLessThanOrEqual(place.wide) }
      if (size === 100 && await page.locator('#tabs').isVisible()) expect(place.brand.bottom - place.brand.top, at).toBeLessThanOrEqual(56)
      // Air above the name, and all of it inside the bar.
      if (size === 100 && await page.locator('#tabs').isVisible()) { expect(place.logo.top, at).toBeGreaterThanOrEqual(8); expect(place.credit.bottom, at).toBeLessThanOrEqual(60) }
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = '' })
    await page.setViewportSize(before)
  }
  await page.goto('/')
  await expect(heading(page, 'A leaf for every look.')).toBeVisible()
  await check(false)
  await createJournal(page)
  await check(true)
  await openSettings(page, /Space used/)
  await check(true)
  await home(page).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await check(false)
  await page.goto('/privacy.html')
  await check(true)
  await home(page).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
})

for (const installed of [false, true]) test('the link to OpenDoers keeps unfinished work' + (installed ? ' in the installed app' : ''), async ({ page, context }) => {
  if (installed) await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await website(context)
  await createJournal(page)
  await openSettings(page, /About Me/)
  await page.getByLabel('About you (optional)').fill('I like quiet colors.')
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Add a look' }).click()
  await page.getByLabel('Photo', { exact: true }).setInputFiles(picture())
  await expect(page.getByAltText('The photo you chose')).toBeVisible()
  await page.getByLabel('Note').fill('Not saved yet')
  const [other] = await Promise.all([context.waitForEvent('page'), credit(page).click()])
  await expect(other).toHaveURL(OWNER)
  expect(await other.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
  await other.close()
  await expect(page.getByLabel('Note')).toHaveValue('Not saved yet')
  await expect(page.getByAltText('The photo you chose')).toBeVisible()
  await page.getByRole('button', { name: 'Save look' }).click()
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible()
  await openSettings(page, /About Me/)
  await expect(page.getByLabel('About you (optional)')).toHaveValue('I like quiet colors.')
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await page.getByLabel('Password', { exact: true }).fill('half a pass')
  const [again] = await Promise.all([context.waitForEvent('page'), credit(page).click()])
  await again.close()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('half a pass')
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
})

// A page with one More button at a place of its own.
async function withMore(page, style, count = 3) {
  await page.goto('/privacy.html')
  await page.evaluate(async ({ style, count }) => {
    const { more } = await import('./ui.mjs'), scope = new AbortController()
    window.done = []
    window.leave = () => scope.abort()
    const node = more(() => [false, ...Array.from({ length: count }, (_, i) => ({ text: i ? 'Row ' + i : 'Edit the date and the note', action: () => window.done.push(i) })),
      { text: 'Delete', danger: true, action: () => window.done.push('delete') }], { signal: scope.signal })
    const room = document.createElement('div')
    room.style.height = '3000px'
    document.body.append(room, node)
    node.style.cssText = 'position: fixed; ' + style
  }, { style, count })
  return { opener: page.getByRole('button', { name: 'More', exact: true }), list: page.getByRole('dialog', { name: 'More' }) }
}
const box = locator => locator.evaluate(node => { const { left, top, right, bottom } = node.getBoundingClientRect(); return { left, top, right, bottom } })

test('More opens beside its button at every edge, and stays in the window', async ({ page }) => {
  for (const [width, height, size] of [[320, 568, 100], [320, 568, 200], [390, 844, 100], [1280, 800, 100]]) {
    await page.setViewportSize({ width, height })
    for (const style of ['top: 4px; left: 4px', 'top: 4px; right: 4px', 'bottom: 4px; left: 4px', 'bottom: 4px; right: 4px', 'top: 45%; left: 40%']) {
      const { opener, list } = await withMore(page, style, 9), at = `${width} px, ${size}%, ${style}`
      await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, size)
      await opener.click()
      const button = await box(opener), menu = await box(list)
      expect(menu.top >= button.bottom || menu.bottom <= button.top, at).toBe(true)
      for (const edge of [menu.left, menu.top, width - menu.right, height - menu.bottom]) expect(edge, at).toBeGreaterThanOrEqual(0)
      await list.getByRole('button', { name: 'Delete' }).click()
      expect(await page.evaluate(() => window.done), at).toEqual(['delete'])
    }
  }
})

test('More works with the keyboard and closes in every usual way', async ({ page }) => {
  const { opener, list } = await withMore(page, 'top: 200px; right: 20px'), row = name => list.getByRole('button', { name })
  await expect(opener).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(opener).toHaveAttribute('aria-expanded', 'true')
  await expect(row('Edit the date')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(row('Row 1')).toBeFocused()
  await page.keyboard.press('End')
  await expect(row('Delete')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(row('Edit the date')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(row('Delete')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  // A tap outside, also on the button itself, only closes.
  for (const [x, y] of [[20, 500], await box(opener).then(at => [(at.left + at.right) / 2, (at.top + at.bottom) / 2])]) {
    await opener.click()
    await expect(list).toBeVisible()
    await page.mouse.click(x, y)
    await expect(list).toHaveCount(0)
  }
  expect(await page.evaluate(() => window.done)).toEqual([])
  await opener.click()
  await page.evaluate(() => window.leave())
  await expect(list).toHaveCount(0)
})
