import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { PASSWORD, addLook, createJournal, fits, fromMore, heading, openSettings, revision, tab, unfold, unlock } from './helpers.mjs'

const KEY = 'sk-fictional-not-a-real-key-000000001', NEXT = 'sk-fictional-not-a-real-key-000000002'
const field = page => page.getByLabel('OpenAI key'), ready = (page, end = '0001') => expect(page.getByText('Your key ends in ' + end + '.')).toBeVisible()
const toast = (page, text) => expect(page.locator('#toast')).toHaveText(text)

// OpenAI is simulated. Nothing reaches the internet.
let asked, answer, problems
test.beforeEach(async ({ page }) => {
  asked = []
  answer = 200
  problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => problems.push(message.text()))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const request = route.request()
    if (request.method() !== 'OPTIONS') asked.push(request.method() + ' ' + request.url())
    if (!answer) return route.abort()
    return route.fulfill({ status: answer, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' })
  })
})
test.afterEach(() => expect(problems.join()).not.toContain('sk-fictional'))

const databases = page => page.evaluate(async () => {
  const open = await new Promise(resolve => { const request = indexedDB.open('lookleaf-vault'); request.onsuccess = () => resolve(request.result) })
  const rows = await new Promise(resolve => { const request = open.transaction('state').objectStore('state').getAllKeys(); request.onsuccess = () => resolve(request.result) })
  open.close()
  return rows
})

test('a key is checked, saved, used until the lock or remembered, and removed', async ({ page }) => {
  await createJournal(page)
  await openSettings(page, /OpenAI key/)
  await page.getByText('How to get a key').click()
  await expect(page.getByText('with a hard limit')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create a key' })).toHaveAttribute('href', 'https://platform.openai.com/api-keys')
  await expect(page.getByLabel('Remember on this device')).toBeChecked()
  await expect(page.getByLabel('Sync to my other devices')).toBeHidden()
  await field(page).fill('not a key')
  await field(page).press('Enter')
  await expect(page.getByRole('alert')).toContainText('does not look like an OpenAI key')
  await expect(field(page)).toBeFocused()
  expect(asked).toEqual([])
  answer = 401
  await field(page).fill(KEY)
  await page.getByRole('button', { name: 'Check and save' }).click()
  await expect(page.getByRole('alert')).toContainText('OpenAI did not accept your key')
  await expect(page.getByRole('button', { name: 'Save without checking' })).toBeHidden()
  await fits(page)

  answer = 200
  await page.getByLabel('Remember on this device').uncheck()
  await page.getByRole('button', { name: 'Check and save' }).click()
  await ready(page)
  await expect(page.getByLabel('Remember on this device')).not.toBeChecked()
  expect(await page.locator('main').innerHTML()).not.toContain(KEY)
  expect(await page.getByText('0001', { exact: true }).evaluate(node => node.translate)).toBe(false)
  await tab(page, 'Journal').click()
  await openSettings(page, /OpenAI key/)
  await ready(page)
  await page.reload()
  await expect(field(page)).toBeVisible()

  await field(page).fill(KEY)
  await page.getByRole('button', { name: 'Check and save' }).click()
  await ready(page)
  await fromMore(page, 'Check key')
  await toast(page, 'OpenAI accepts this key.')
  expect(new Set(asked)).toEqual(new Set(['GET https://api.openai.com/v1/models']))
  await page.reload()
  await ready(page)

  await fromMore(page, 'Replace key')
  await expect(field(page)).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await ready(page)
  await fromMore(page, 'Replace key')
  await field(page).fill(NEXT)
  await page.getByRole('button', { name: 'Check and replace' }).click()
  await ready(page, '0002')
  // Changing the choice keeps the key.
  await page.getByLabel('Remember on this device').uncheck()
  await expect(page.getByLabel('Remember on this device')).not.toBeChecked()
  expect(await databases(page)).not.toContain('secret/openai')
  await page.getByLabel('Remember on this device').check()
  await toast(page, 'Saved.')
  await expect.poll(() => databases(page)).toContain('secret/openai')
  await fromMore(page, 'Remove key')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove key' }).click()
  await expect(field(page)).toBeVisible()
  await expect(page.getByText('OpenAI charges you for each use.')).toBeVisible()
  expect(await databases(page)).not.toContain('secret/openai')
})

test('without a connection the key can be saved unchecked', async ({ page }) => {
  await createJournal(page)
  await openSettings(page, /OpenAI key/)
  answer = 0
  await field(page).fill(KEY)
  await page.getByRole('button', { name: 'Check and save' }).click()
  await expect(page.getByRole('alert')).toHaveText('OpenAI could not be reached. Check your connection.')
  await page.getByRole('button', { name: 'Save without checking' }).click()
  await ready(page)
  await fromMore(page, 'Check key')
  await expect(page.getByRole('alert')).toContainText('could not be reached')
})

test('a change in another tab shows at once, but never over a key being typed', async ({ page, context }) => {
  await createJournal(page)
  const other = await context.newPage()
  await other.route('https://api.openai.com/**', route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' }))
  await other.goto('/')
  await unlock(other)
  await openSettings(other)
  await openSettings(page, /OpenAI key/)
  await field(page).fill('half typed')
  const seen = await revision(page)
  await other.getByLabel('Conversations to keep').fill('12')
  await other.getByLabel('Conversations to keep').press('Tab')
  await expect.poll(() => revision(page)).not.toBe(seen)
  await expect(field(page)).toHaveValue('half typed')
  // The list itself follows too.
  await field(page).fill('')
  await openSettings(page)
  await expect(page.getByLabel('Conversations to keep')).toHaveValue('12')
  await other.getByRole('radio', { name: 'Cobalt' }).check()
  await expect(page.getByRole('radio', { name: 'Cobalt' })).toBeChecked()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('cobalt')
})

test('notices, the number of conversations and the cost', async ({ page }) => {
  await createJournal(page)
  await openSettings(page, /OpenAI key/)
  // Nothing to show about the cost yet.
  await expect(field(page)).toBeVisible()
  await expect(page.locator('h2:visible')).toHaveCount(0)
  await openSettings(page)
  const limit = page.getByLabel('Conversations to keep'), asks = page.getByRole('switch', { name: 'Ask before sending' }), picture = page.getByRole('switch', { name: 'Ask before changing my photo' })
  await expect(asks).toBeChecked()
  await expect(picture).toBeHidden()
  await expect(limit).toHaveValue('10')
  for (const text of ['0', '1001', 'ten', '']) {
    await limit.fill(text)
    await limit.press('Tab')
    await expect(page.getByRole('alert')).toHaveText('Type a whole number from 1 to 1000.')
  }
  await limit.fill('25')
  await limit.press('Enter')
  await expect(page.getByRole('alert')).toBeHidden()
  await page.evaluate(async password => {
    const [{ unlock }, { recordUsage }, { createStore }, { setPreference }] = await Promise.all([import('./vault/vault.mjs'), import('./screens/settings/usage.mjs'), import('./journal/store.mjs'), import('./journal/edit.mjs')])
    const vault = await unlock(password)
    // As the notices in Chat do once they are confirmed.
    await createStore(vault).update((journal, clock) => { for (const name of ['askBeforeSending', 'pictureNotice']) setPreference(journal, clock, name, false) })
    await recordUsage(vault, { cost: 0.004 })
    await recordUsage(vault, { cost: 0.0052 })
    await recordUsage(vault, null)
    await recordUsage(vault, { cost: 0.5 }, new Date(2026, 4, 1))
    vault.close()
  }, PASSWORD)
  await page.reload()
  await expect(limit).toHaveValue('25')
  await expect(asks).not.toBeChecked()
  await asks.click()
  await expect(asks).toBeChecked()
  // Off again only after the person confirms it.
  await asks.click()
  await expect(page.getByRole('dialog')).toContainText('OpenAI charges your account')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(asks).toBeChecked()
  await asks.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send without asking' }).click()
  await expect(asks).not.toBeChecked()
  // The notice about pictures can only be turned on here.
  await picture.focus()
  await page.keyboard.press('Space')
  await expect(picture).toBeChecked()
  await expect(picture).toBeDisabled()
  await page.reload()
  await expect(asks).not.toBeChecked()
  await expect(picture).toBeHidden()
  await page.getByRole('button', { name: /OpenAI key/ }).click()
  await expect(page.getByText('This month: 3 AI answers, about $0.009 plus 1 with unknown cost.')).toBeVisible()
  await expect(page.getByText('Since May 2026: 4 AI answers, about $0.51 plus 1 with unknown cost.')).toBeVisible()
  await fits(page)
})

test('colors and light or dark show at once, stay on the lock screen and end with the journal', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  const look = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), light = await look()
  await expect(page.getByRole('radio', { name: 'Teal' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Automatic', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const before = await revision(page)
  await page.getByRole('radio', { name: 'Berry' }).check()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  const dark = await look()
  expect(dark).not.toBe(light)
  await fits(page)
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Berry' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await page.reload()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  expect(await look()).toBe(dark)
  await unlock(page)
  expect(await revision(page)).toBe(before) // The journal knows nothing of it.
  await openSettings(page)
  await page.getByRole('button', { name: 'Delete journal' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete journal' }).click()
  await expect(page.getByRole('button', { name: 'Start your journal' })).toBeVisible()
  expect(await look()).toBe(light)
})

test('numbers and their units stay on a narrow phone with very large text', async ({ page }) => {
  await createJournal(page)
  await page.setViewportSize({ width: 320, height: 800 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await openSettings(page)
  await expect(page.getByLabel('Lock after')).toBeVisible()
  await fits(page)
  await page.getByRole('button', { name: /Space used/ }).click()
  await expect(page.getByLabel('Warn me above')).toBeVisible()
  await fits(page)
})

test('the storage limit is typed freely and warns when a photo goes over it', async ({ page }) => {
  await createJournal(page)
  await openSettings(page, /Space used/)
  await expect(page.getByText(/^Your journal takes \d+ KB on this device\.$/)).toBeVisible()
  const limit = page.getByLabel('Warn me above')
  await expect(limit).toHaveValue('')
  await limit.fill('99')
  await limit.press('Tab')
  await expect(page.getByRole('alert')).toHaveText('Type a whole number from 100 to 1,000,000, or leave this empty.')
  await expect(limit).toHaveValue('99')
  await fits(page)
  await limit.fill('1,000')
  await limit.press('Tab')
  await toast(page, 'Saved.')
  await expect(limit).toHaveValue('1000')
  await limit.fill('100')
  await limit.press('Tab')
  // A stand-in for a big photo that nothing in the journal names. The next save clears it.
  await page.evaluate(() => new Promise(resolve => {
    const real = IDBObjectStore.prototype.openCursor
    IDBObjectStore.prototype.openCursor = function (...input) {
      const request = real.apply(this, input), result = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'result').get
      Object.defineProperty(request, 'result', { get() { const cursor = result.call(this); return cursor && { value: { size: 150_000_000 }, continue: () => cursor.continue() } } })
      return request
    }
    resolve()
  }))
  await addLook(page, { note: 'One too many' })
  await expect(page.locator('#toast')).toContainText('more than your limit of 100 MB. Nothing is deleted.')
  await fits(page)
  await openSettings(page, /Space used/)
  await expect(page.getByText('more than your limit of 100 MB. To make room')).toBeVisible()
  await fits(page)
  await limit.fill('')
  await limit.press('Tab')
  await expect(page.locator('main').getByText('more than your limit')).toBeHidden()
})

test('a backup holds no key, and the restored journal asks for one', async ({ page, browser }, info) => {
  await createJournal(page)
  await openSettings(page, /OpenAI key/)
  await field(page).fill(KEY)
  await page.getByRole('button', { name: 'Check and save' }).click()
  await ready(page)
  await openSettings(page, /Back up/)
  await unfold(page, 'Good to know')
  await expect(page.getByText('Your OpenAI key and unsaved chat photos are not in it.')).toBeVisible()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const path = await (await waiting).path()
  expect((await readFile(path)).includes('sk-fictional')).toBe(false)
  const context = await browser.newContext({ baseURL: info.project.use.baseURL }), other = await context.newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Open a backup' }).click()
  await other.getByLabel('Backup file').setInputFiles(path)
  await other.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await other.getByRole('button', { name: 'Open backup' }).click()
  await other.getByRole('button', { name: 'Restore', exact: true }).click()
  await openSettings(other, /OpenAI key/)
  await expect(field(other)).toBeVisible()
  await context.close()
})

test('every settings page fits, has one title and works with the keyboard', async ({ page }) => {
  await createJournal(page)
  await openSettings(page)
  await expect(page.locator('.rows > h2')).toHaveText(['Appearance', 'AI', 'Privacy', 'Photos and data', 'About'])
  const pages = { 'OpenAI key and costs': 'OpenAI key and costs', 'About Me': 'About Me', 'Change password': 'Change password', 'Space used': 'Space used', 'Back up': 'Back up',
    'Version and updates': 'Version and updates', Privacy: 'How your data is handled', 'Install the app': 'Install the app', 'Send feedback': 'Send feedback' }
  const late = { 'OpenAI key and costs': field(page), 'Space used': page.getByText(/^Your journal takes/) }
  const row = name => page.locator('.setting[data-page]', { has: page.locator('.name > span:first-child', { hasText: new RegExp('^' + name + '$') }) })
  for (const [name, title] of Object.entries(pages)) {
    await row(name).focus()
    const y = await page.evaluate(() => scrollY)
    await page.keyboard.press('Enter')
    await expect(heading(page, title)).toBeFocused()
    // These pages read something from the vault first. Until then, controls are missing.
    if (late[name]) await expect(late[name]).toBeVisible()
    await fits(page)
    // Every control in the page can be reached with Tab and shows where it is.
    const controls = await page.locator('main').evaluate(main => {
      const list = [...main.querySelectorAll('button, input, textarea, summary, a[href]')].filter(node => !node.disabled && node.checkVisibility() && (node.type !== 'radio' || node.checked))
      list.forEach((node, index) => { node.dataset.order = index })
      return list.length
    })
    // The way back comes before the title.
    await page.locator('main .back').focus()
    const seen = new Set(['0'])
    for (let i = 1; i < controls; i++) {
      await page.keyboard.press('Tab')
      seen.add(await page.evaluate(() => document.activeElement.dataset.order))
    }
    expect(seen.size, name).toBe(controls)
    expect([...seen]).not.toContain(undefined)
    await page.locator('main .back').click()
    // Back at the same row and the same place of the list.
    await expect(row(name)).toBeFocused()
    await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - y), { message: name }).toBeLessThan(3)
  }
})
