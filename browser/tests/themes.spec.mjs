// The color themes: shown before anything is drawn, on every screen, and kept.
import { expect, test } from '@playwright/test'
import { MODES, THEMES } from '../../src/theme.mjs'
import { createJournal, fits, heading, openSettings, tab } from './helpers.mjs'

const COLORS = {
  light: { page: 'rgb(255, 255, 255)', bar: '#ffffff', teal: '#005d66', berry: '#8f1d63' },
  dark: { page: 'rgb(14, 19, 18)', bar: '#0e1312', teal: '#72c6c0', berry: '#eda0d0' },
}
const shown = page => page.evaluate(() => {
  const style = getComputedStyle(document.documentElement)
  return { page: style.backgroundColor, accent: style.getPropertyValue('--accent'), maker: style.getPropertyValue('--maker'), scheme: style.colorScheme,
    bar: [...document.querySelectorAll('meta[name=theme-color]')].filter(meta => matchMedia(meta.media).matches).map(meta => meta.content) }
})
const looks = (theme, mode) => ({ page: COLORS[mode].page, accent: COLORS[mode][theme], maker: mode === 'dark' ? '#83c98f' : '#176642', scheme: mode, bar: [COLORS[mode].bar] })
// As Settings does it. The page itself loads the module, so this is the same one.
const choose = (page, choice) => page.evaluate(async choice => (await import('/theme.mjs')).applyTheme(choice), choice)

test('without a choice the colors are the usual ones and follow the device', async ({ page }) => {
  await page.goto('/')
  await expect.poll(() => shown(page)).toEqual(looks('teal', 'light'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(() => shown(page)).toEqual(looks('teal', 'dark'))
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('a choice shows at once, after a refresh, on the lock screen and on the page about data', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  await page.getByRole('radio', { name: 'Berry' }).check()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  expect(await shown(page)).toEqual(looks('berry', 'dark'))
  await fits(page)
  // A new visit in another tab has no pass, so it asks for the password.
  const other = await page.context().newPage()
  await other.goto('/')
  await expect(heading(other, 'Unlock your journal')).toBeVisible()
  expect(await shown(other)).toEqual(looks('berry', 'dark'))
  // Another tab follows, and Automatic follows the device again.
  await page.getByRole('button', { name: 'Automatic', exact: true }).click()
  await expect.poll(() => shown(other)).toEqual(looks('berry', 'light'))
  await other.goto('/privacy')
  await expect(heading(other, 'How your data is handled')).toBeVisible()
  expect(await shown(other)).toMatchObject({ accent: COLORS.light.berry, page: COLORS.light.page })
  await other.close()
  await page.reload()
  await expect(tab(page, 'Journal')).toBeVisible()
  expect(await shown(page)).toEqual(looks('berry', 'light'))
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ 'lookleaf-theme': 'berry auto' })
})

test('no page is drawn in other colors first', async ({ page }) => {
  await page.goto('/')
  await choose(page, { theme: 'berry', mode: 'dark' })
  await page.addInitScript(() => {
    window.seen = []
    const look = () => {
      if (document.body) window.seen.push(getComputedStyle(document.documentElement).backgroundColor + ' ' + document.documentElement.dataset.theme)
      requestAnimationFrame(look)
    }
    new MutationObserver((_, watch) => { if (document.body) { watch.disconnect(); requestAnimationFrame(look) } }).observe(document, { childList: true, subtree: true })
  })
  await page.reload()
  await expect(heading(page, 'A leaf for every look.')).toBeVisible()
  expect([...new Set(await page.evaluate(() => window.seen))]).toEqual([COLORS.dark.page + ' berry'])
})

test('an unknown choice and blocked storage show the usual colors, and the choice still works', async ({ page }) => {
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('lookleaf-theme', 'neon midnight'))
  await page.reload()
  expect(await shown(page)).toEqual(looks('teal', 'light'))
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } }))
  await page.reload()
  await expect(heading(page, 'A leaf for every look.')).toBeVisible()
  await choose(page, { theme: 'berry' })
  expect(await shown(page)).toEqual(looks('berry', 'light'))
  expect(problems).toEqual([])
})

test('a dot has the color of its theme on a page in another one', async ({ page }) => {
  await page.goto('/')
  await choose(page, { theme: 'cobalt' })
  for (const { id: mode } of MODES.slice(1)) {
    await choose(page, { mode })
    const colors = await page.evaluate(ids => ids.map(id => {
      const dot = document.createElement('i')
      dot.dataset.theme = id
      document.body.append(dot)
      return getComputedStyle(dot).getPropertyValue('--accent')
    }), THEMES.map(theme => theme.id))
    expect(new Set(colors).size).toBe(THEMES.length)
    expect(colors.slice(0, 2)).toEqual([COLORS[mode].teal, COLORS[mode].berry])
  }
})
