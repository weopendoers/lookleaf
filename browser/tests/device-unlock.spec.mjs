import { expect, test } from '@playwright/test'
import { startBench } from '../drive-bench/bench.mjs'
import { addLook, fits, heading, NEXT_PASSWORD, openSettings, PASSWORD, unlock } from './helpers.mjs'

// Chrome's virtual authenticator stands in for a fingerprint, face or device
// code. It needs a host name, so these tests use localhost.
const url = `http://localhost:${process.env.LOOKLEAF_PORT || 27900}/`
async function authenticator(page, options = {}) {
  const client = await page.context().newCDPSession(page)
  await client.send('WebAuthn.enable')
  const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1',
    transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, ...options } })
  return { verify: isUserVerified => client.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }),
    forget: () => client.send('WebAuthn.clearCredentials', { authenticatorId }) }
}
const offer = page => page.getByRole('dialog', { name: 'Open it without typing?' })
async function createJournal(page) {
  await page.goto(url)
  await page.getByRole('button', { name: 'Start your journal' }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create journal' }).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
}
const onOff = page => page.getByRole('switch', { name: 'Unlock with this device' })
async function turnOn(page, password = PASSWORD) {
  await openSettings(page)
  await onOff(page).click()
  await offer(page).getByLabel('Password').fill(password)
  await offer(page).getByRole('button', { name: 'Turn on' }).click()
}
async function lock(page) {
  await openSettings(page)
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
}
const device = page => page.getByRole('button', { name: 'Unlock with this device' })

test('the device opens the journal, also after a password change, until it is turned off', async ({ page }) => {
  await authenticator(page)
  await createJournal(page)
  await addLook(page, { note: 'Behind the device lock' })
  // Offered once, after the first look.
  await expect(offer(page)).toContainText('So can anyone else who knows that code.')
  await fits(page)
  if (process.env.LOOKLEAF_SHOTS) await page.screenshot({ path: process.env.LOOKLEAF_SHOTS + '/offer-' + test.info().project.name + '.png' })
  await offer(page).getByRole('button', { name: 'Not now' }).click()
  await addLook(page, { note: 'Another one' })
  await page.waitForTimeout(300)
  await expect(offer(page)).toHaveCount(0)
  await turnOn(page, 'Fictional wrong password')
  await expect(offer(page).getByRole('alert')).toContainText('does not open this journal')
  await offer(page).getByRole('button', { name: 'Not now' }).click()
  await expect(onOff(page)).not.toBeChecked()
  await turnOn(page)
  await expect(onOff(page)).toBeChecked()
  await lock(page)
  await device(page).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()

  await openSettings(page, /Change password/)
  const change = page.locator('form', { hasText: 'Repeat password' })
  await change.getByLabel('Current password').fill(PASSWORD)
  await change.getByLabel('Password', { exact: true }).fill(NEXT_PASSWORD)
  await change.getByLabel('Repeat password').fill(NEXT_PASSWORD)
  await change.getByRole('button', { name: 'Change password' }).click()
  await expect(page.locator('#toast')).toHaveText('Your password was changed.')
  await lock(page)
  await device(page).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()

  await openSettings(page)
  await expect(onOff(page)).toBeChecked()
  await onOff(page).click()
  await expect(page.locator('#toast')).toHaveText('Only your password opens the journal now.')
  await expect(onOff(page)).not.toBeChecked()
  await lock(page)
  await expect(device(page)).toBeHidden()
  await unlock(page, NEXT_PASSWORD)
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
})

test('a failed check or a lost credential leaves the journal locked, and the password works', async ({ page }) => {
  const { verify, forget } = await authenticator(page)
  await createJournal(page)
  await turnOn(page)
  await expect(onOff(page)).toBeChecked()
  await lock(page)
  await verify(false)
  await device(page).click()
  await expect(page.getByRole('alert')).toContainText('use your password')
  await verify(true)
  await forget()
  await device(page).click()
  await expect(page.getByRole('alert')).toContainText('use your password')
  await expect(heading(page, 'Unlock your journal')).toBeVisible()
  await unlock(page)
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
})

test('a device that cannot protect a key is refused', async ({ page }) => {
  await authenticator(page, { hasPrf: false })
  await createJournal(page)
  await turnOn(page)
  await expect(offer(page).getByRole('alert')).toContainText('Device unlock is unavailable')
  await page.keyboard.press('Escape')
  await expect(onOff(page)).not.toBeChecked()
  await lock(page)
  await expect(device(page)).toBeHidden()
})

test('turned on after the first look, the device opens the journal, and the password still does', async ({ page }) => {
  await authenticator(page)
  // The first time the person closes the prompt.
  await page.addInitScript(() => {
    const real = CredentialsContainer.prototype.create
    CredentialsContainer.prototype.create = async () => { CredentialsContainer.prototype.create = real; throw new DOMException('Closed', 'NotAllowedError') }
  })
  await createJournal(page)
  await addLook(page, { note: 'The first one' })
  const on = offer(page).getByRole('button', { name: 'Turn on' })
  await offer(page).getByLabel('Password').fill('Fictional wrong password')
  await on.click()
  await expect(offer(page).getByRole('alert')).toContainText('does not open this journal')
  await offer(page).getByLabel('Password').fill(PASSWORD)
  await on.click()
  await expect(offer(page).getByRole('alert')).toContainText('did not finish')
  await on.click()
  await expect(page.locator('#toast')).toHaveText('You can now unlock with this device.')
  await expect(offer(page)).toHaveCount(0)
  await lock(page)
  await device(page).click()
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
  await lock(page)
  await unlock(page)
  await expect(heading(page, 'What are you wearing today?')).toBeVisible()
})

test('with Google Drive the device opens the journal, and it syncs', async ({ page }, info) => {
  const bench = await startBench({ port: Number(process.env.LOOKLEAF_PORT || 27900) + 70 + info.parallelIndex * 3, host: 'localhost' })
  try {
    await authenticator(page)
    await page.goto(bench.app)
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await page.getByRole('button', { name: /Robin Vale/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'No', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByLabel('Repeat password').fill(PASSWORD)
    await page.getByRole('button', { name: 'Create journal' }).click()
    await expect(page.getByRole('button', { name: 'Synced', exact: true })).toBeVisible()
    await addLook(page, { note: 'The first one' })
    await offer(page).getByLabel('Password').fill(PASSWORD)
    await offer(page).getByRole('button', { name: 'Turn on' }).click()
    await expect(page.locator('#toast')).toHaveText('You can now unlock with this device.')
    await expect(page.getByRole('button', { name: 'Synced', exact: true })).toBeVisible()
    await lock(page)
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await page.getByRole('button', { name: 'Delete this journal' }).click()
    await expect(page.getByRole('dialog')).toContainText('Ordinary pictures there do not.')
    await page.keyboard.press('Escape')
    await page.goBack()
    await device(page).click()
    await expect(heading(page, 'What are you wearing today?')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Synced', exact: true })).toBeVisible()
  } finally { await bench.close() }
})

test('a device that cannot unlock the journal is not offered it', async ({ page }) => {
  await page.addInitScript(() => { delete window.PublicKeyCredential })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start your journal' }).click()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Repeat password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create journal' }).click()
  await addLook(page, { note: 'The first one' })
  await expect(offer(page)).toHaveCount(0)
  await openSettings(page)
  await expect(page.getByRole('button', { name: /Space used/ })).toContainText('KB') // Late values are there.
  await expect(onOff(page)).toBeHidden()
})
