// The shared controls of ui.mjs, on a page of their own.
import { expect, test } from '@playwright/test'
import { fits } from './helpers.mjs'

async function controls(page) {
  await page.goto('/privacy.html')
  await page.evaluate(async () => {
    const { button, group, rows, selectRow, settingRow, switchRow, switcher } = await import('./ui.mjs'), done = window.done = []
    const real = { remember: false, ask: true, quality: 'balanced' }
    const kept = name => ({ read: () => real[name], change: value => { real[name] = value; done.push(name + ' ' + value) } })
    window.account = settingRow({ icon: 'i-drive', name: 'Google Drive', value: 'Synced', more: 'a.very.long.address.for.a.test@example.com', open: () => done.push('drive') })
    const main = document.querySelector('main')
    main.className = 'screen'
    main.replaceChildren(
      group('acts', button('Try on other clothes', () => done.push('try'), 'act i-hanger'), button('Show me an idea', () => done.push('idea'), 'act i-idea')),
      group('acts tall', ...[['Favorite', 'heart'], ['Edit', 'edit'], ['Ask AI', 'ask'], ['Try on', 'hanger']].map(([text, icon]) => button(text, () => done.push(text), 'act i-' + icon))),
      switcher('View', [{ value: 'calendar', text: 'Calendar', icon: 'i-calendar' }, { value: 'list', text: 'List', icon: 'i-list' }], 'calendar', value => done.push(value)).node,
      switcher('Light or dark', [{ value: 'light', text: 'Light' }, { value: 'dark', text: 'Dark' }, { value: 'auto', text: 'Automatic' }], 'auto', value => done.push(value)).node,
      rows('AI and photos', window.account.node, switchRow({ icon: 'i-memory', name: 'Remember things about me', ...kept('remember') }).all,
        switchRow({ icon: 'i-ask', name: 'Ask before sending', more: 'Costs stay visible.', ...kept('ask') }).all,
        switchRow({ icon: 'i-unlock', name: 'Unlock with this device', read: () => false, change: async () => { throw Object.assign(new Error('Not possible here.'), { code: 'TEST' }) } }).all,
        selectRow({ icon: 'i-photo', name: 'Photo quality', options: [{ value: 'compact', text: 'Compact' }, { value: 'balanced', text: 'Balanced' }], ...kept('quality') }).all,
        settingRow({ icon: 'i-lock', name: 'Lock now', action: () => done.push('lock') }).node,
        settingRow({ icon: 'i-trash', name: 'Delete journal', danger: true, action: () => done.push('delete') }).node,
        settingRow({ icon: 'i-maker', name: 'Version', value: '0.1.0' }).node))
  })
}

test('every shared control has a target of 44 px, an icon that exists and room for its words', async ({ page }) => {
  for (const [width, size] of [[320, 100], [390, 100], [1280, 100], [320, 200]]) {
    await page.setViewportSize({ width, height: 800 })
    await controls(page)
    await page.evaluate(size => { document.documentElement.style.fontSize = size + '%' }, size)
    const at = `${width} px, ${size}%`
    expect(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(node => node.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map(node => node.textContent)), at).toEqual([])
    await fits(page)
    const found = await page.locator('main :is(button, .setting)').evaluateAll(nodes => nodes.map(node => {
      const { width, height } = node.getBoundingClientRect(), icon = getComputedStyle(node, '::before').maskImage
      return { name: node.textContent, small: width < 43.9 || height < 43.9, cut: node.scrollWidth > node.clientWidth + 1, icon: !/i-/.test(node.className) || icon.startsWith('url(') }
    }))
    expect(found.length, at).toBe(19)
    expect(found.filter(item => item.small || item.cut || !item.icon), at).toEqual([])
  }
})

test('a switch of two or three changes once per choice and tells which is chosen', async ({ page }) => {
  await controls(page)
  const list = page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' })
  await expect(page.getByRole('group', { name: 'Light or dark' }).getByRole('button', { pressed: true })).toHaveText('Automatic')
  await list.click()
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { pressed: true })).toHaveCount(1)
  expect(await page.evaluate(() => window.done)).toEqual(['list'])
})

test('settings rows work by tap on the whole line and by keyboard, and show what is true', async ({ page }) => {
  await controls(page)
  await page.getByRole('button', { name: /^Google Drive/ }).click()
  await page.getByRole('button', { name: 'Lock now' }).click()
  const row = name => page.getByRole('switch', { name })
  await expect(row('Remember things about me')).not.toBeChecked()
  await expect(row('Ask before sending')).toBeChecked()
  await page.getByText('Remember things about me').click()
  await expect(row('Remember things about me')).toBeChecked()
  await row('Ask before sending').focus()
  await page.keyboard.press('Space')
  await expect(row('Ask before sending')).not.toBeChecked()
  await page.getByLabel('Photo quality').selectOption('Compact')
  expect(await page.evaluate(() => window.done)).toEqual(['drive', 'lock', 'remember true', 'ask false', 'quality compact'])
  // What could not be changed goes back, and says why.
  await page.getByText('Unlock with this device').click()
  await expect(page.getByRole('alert').filter({ hasText: 'Not possible here.' })).toBeVisible()
  await expect(row('Unlock with this device')).not.toBeChecked()
  await expect(page.getByRole('button', { name: /Version/ })).toHaveCount(0)
  await page.evaluate(() => window.account.show('Paused'))
  await expect(page.getByRole('button', { name: 'Google Drive Paused', exact: true })).toBeVisible()
})
