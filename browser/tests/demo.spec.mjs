// The demo: the normal app with a sample journal that is never stored.
import { expect, test } from '@playwright/test'
import { PASSWORD, addLook, createJournal, fits, fitsNarrow, heading, lookAction, openSettings, picture, revision, shown, tab, unlock } from './helpers.mjs'

const strip = page => page.getByRole('region', { name: 'Demo' })
// The calendar is the first view. Its headline is the month.
const inJournal = page => expect(page.getByRole('button', { name: 'Add a look', exact: true })).toBeVisible()
async function startDemo(page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the demo' }).click()
  await inJournal(page)
  await expect(strip(page)).toBeVisible()
}
// Every address that the page and its worker ask for outside this site.
function outside(context) {
  const found = []
  context.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') found.push(request.url()) })
  return found
}
// Everything this browser keeps for the site, except the offline files.
const storage = page => page.evaluate(async () => {
  const databases = {}
  for (const { name } of await indexedDB.databases()) {
    if (!/vault|reload/.test(name)) continue
    const db = await new Promise((resolve, reject) => { const open = indexedDB.open(name); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error) })
    for (const store of db.objectStoreNames) databases[name + '/' + store] = await new Promise(resolve => { const all = db.transaction(store).objectStore(store).getAllKeys(); all.onsuccess = () => resolve(all.result) })
    db.close()
  }
  return { databases, session: Object.keys(sessionStorage), local: Object.keys(localStorage).filter(name => /vault|journal|demo|theme/i.test(name)) }
})
const looks = page => page.locator('.day img')

test('opens a filled journal at once and shows every part', async ({ page, context }) => {
  const sent = outside(context), problems = []
  page.on('pageerror', error => problems.push(String(error)))
  await startDemo(page)
  await shown(looks(page).first())
  await fits(page)
  // Trends
  await page.getByRole('button', { name: 'Trends', exact: true }).click()
  await page.getByRole('button', { name: /Formality/ }).first().click()
  await expect(heading(page, 'Formality')).toBeVisible()
  await fits(page)
  // The finished conversation and the finished picture
  await tab(page, 'Chat').click()
  await page.getByRole('button', { name: 'Past chats' }).click()
  await page.getByRole('button', { name: /team lunch/ }).first().click()
  await expect(page.getByText('It is relaxed enough for lunch')).toBeVisible()
  await fitsNarrow(page)
  await page.goBack()
  await page.getByRole('button', { name: /Swap the jeans/ }).first().click()
  await shown(page.getByAltText('Picture made by AI').first())
  await expect(page.getByText('Not a guide to fit. Face and body may differ.')).toBeVisible()
  await fits(page)
  expect(sent).toEqual([])
  expect(problems).toEqual([])
})

test('people can add, edit and delete, and nothing is left after a reload', async ({ page, context }) => {
  const sent = outside(context)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible() // It has looked for a journal by now.
  const before = await storage(page)
  await startDemo(page)
  await addLook(page, { note: 'Added in the demo', date: '2026-05-01' })
  await lookAction(page, 'Edit')
  await page.getByLabel('Note').fill('Changed in the demo')
  await page.getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('Changed in the demo')).toBeVisible()
  await lookAction(page, 'Delete')
  await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click()
  await inJournal(page)
  await expect(page.getByText('Changed in the demo')).toHaveCount(0)
  // The colors change only until the demo ends.
  await openSettings(page)
  const theme = () => page.locator('html').getAttribute('data-theme')
  const own = await theme()
  await page.getByRole('radio', { name: 'Berry' }).check()
  await expect.poll(theme).toBe('berry')
  await expect(page.getByRole('button', { name: 'Delete journal' })).toHaveCount(0)
  expect(await storage(page)).toEqual(before)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible()
  await expect(strip(page)).toBeHidden()
  expect(await theme()).toBe(own)
  expect(await storage(page)).toEqual(before)
  expect(sent).toEqual([])
})

test('where AI would answer, it says so and shows the example', async ({ page, context }) => {
  const sent = outside(context)
  await startDemo(page)
  await tab(page, 'Chat').click()
  await page.getByRole('textbox').first().fill('What goes with a rust sweater?')
  await expect(page.getByText('Nothing goes to OpenAI in the demo.')).toBeVisible()
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await expect(page.getByText('AI answers in a journal of your own.')).toBeVisible()
  await expect(page.getByLabel('OpenAI key')).toHaveCount(0)
  await fitsNarrow(page)
  await page.getByRole('button', { name: 'See an example' }).click()
  await expect(page.getByText('It is relaxed enough for lunch')).toBeVisible()
  for (const [name, text] of [['OpenAI key', 'AI works with your own OpenAI key'], ['Back up', 'You can back up a journal of your own.'], ['Change password', 'A journal of your own has a password']]) {
    await openSettings(page, name)
    await expect(page.getByText(text)).toBeVisible()
    await expect(page.locator('input[type=password], .secret')).toHaveCount(0)
  }
  // A new trend can be rated by hand, not by AI.
  await tab(page, 'Journal').click()
  await page.getByRole('button', { name: 'Trends', exact: true }).click()
  await page.getByRole('button', { name: 'Add a trend' }).click()
  await page.getByLabel('What do you want to rate?').fill('Cut')
  await page.getByRole('button', { name: /^Save/ }).click()
  await page.getByRole('button', { name: /^Rate / }).first().click()
  await expect(page.getByText('AI rates looks in a journal of your own.')).toBeVisible()
  expect(sent).toEqual([])
})

// The line of the demo takes room, and still nothing lies over another button.
test('in Chat every button is free, also below two looks after a visit to the Journal', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 })
  await startDemo(page)
  await tab(page, 'Chat').click()
  const journal = page.getByRole('button', { name: 'From Journal' }), dock = page.locator('.dock')
  const above = async control => {
    await expect(control).toBeInViewport({ ratio: 1 })
    const area = await control.boundingBox()
    expect(area.y + area.height).toBeLessThanOrEqual((await dock.boundingBox()).y + 1)
  }
  await above(journal)
  await expect(page.getByLabel('Include About Me')).toBeHidden()
  await journal.click()
  const pick = page.getByRole('dialog', { name: 'Choose looks' })
  await pick.getByRole('button', { name: /Errands/ }).click()
  await pick.getByRole('button', { name: /Theater/ }).click()
  await pick.getByRole('button', { name: /^Add/ }).click()
  await expect(page.locator('.tile')).toHaveCount(2)
  await page.getByRole('textbox').first().fill('Which one?')
  await expect(page.getByLabel('Include About Me')).toBeHidden()
  await tab(page, 'Journal').click()
  await tab(page, 'Chat').click()
  await expect(page.locator('.tile .try')).toHaveCount(2)
  for (const control of await page.locator('.tile .try').all()) await above(control)
})

test('Start my journal leads to a new journal, and Back to the start', async ({ page }) => {
  await startDemo(page)
  await addLook(page)
  await expect(page.locator('#toast')).toHaveText('Saved')
  await strip(page).getByRole('button', { name: 'Start my journal' }).click()
  await expect(heading(page, 'Create your journal')).toBeVisible()
  expect(await page.locator('#toast').textContent()).toBe('') // Nothing from the demo comes along.
  await expect(strip(page)).toBeHidden()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible()
  await page.getByRole('button', { name: 'Try the demo' }).click()
  await inJournal(page)
  await tab(page, 'Chat').click()
  await page.goBack()
  await inJournal(page)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible()
  // A journal of one's own can start right after it, without the demo's looks.
  await page.getByRole('button', { name: /Use this browser only|Start your journal/ }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create journal' }).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Past chats' })).toBeHidden()
})

test('a real journal in the same browser is not read, changed or locked', async ({ page, context }) => {
  await createJournal(page)
  await addLook(page, { note: 'My own look' })
  const saved = await revision(page)
  // The start screen shows only without a journal, so this tab does not see it.
  const other = await context.newPage()
  await other.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB)
    window.opened = []
    indexedDB.open = (name, ...more) => { if (/vault/.test(name)) window.opened.push(name); return open(window.hideVault && /vault/.test(name) ? 'empty-vault' : name, ...more) }
    window.hideVault = true
  })
  await startDemo(other)
  await other.evaluate(() => { window.opened = [] })
  await addLook(other, { note: 'Added in the demo' })
  await openSettings(other)
  await other.getByRole('button', { name: 'Leave demo' }).click()
  await expect(other.getByRole('button', { name: 'Try the demo' })).toBeVisible()
  expect(await other.evaluate(() => window.opened.length)).toBeLessThanOrEqual(1) // the start looks for a journal
  await other.close()
  // Still open, unchanged and without the look from the demo.
  await expect(page.getByText('My own look')).toBeVisible()
  expect(await revision(page)).toBe(saved)
  await page.reload()
  await expect(page.getByText('My own look')).toBeVisible()
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await unlock(page)
  await tab(page, 'Journal').click()
  await expect(page.getByText('Added in the demo')).toHaveCount(0)
})

test('offline, the demo says why it cannot open', async ({ page, context }) => {
  await page.goto('/')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Try the demo' }).click()
  await expect(page.getByText('The demo needs an internet connection.')).toBeVisible()
})
