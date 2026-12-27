// Choosing a password looks the same in setup and in Settings.
import { button, element, field, group, input } from './ui.mjs'
import { NEW_PASSWORD_MIN, generatePassword, newPasswordProblem } from './vault/new-password.mjs'
import { failure } from './journal/model.mjs'

export function newPasswordFields() {
  const first = input('password', { autocomplete: 'new-password', required: true, maxLength: 256 })
  const second = input('password', { autocomplete: 'new-password', required: true, maxLength: 256 })
  const show = button('Show', () => reveal(first.type === 'password'), 'quiet show')
  function reveal(visible) {
    first.type = second.type = visible ? 'text' : 'password'
    show.textContent = visible ? 'Hide' : 'Show'
    show.setAttribute('aria-label', show.textContent + ' password')
  }
  reveal(false)
  // For when it is shown. A translated page would show other words than the
  // password, and a translation service would receive it.
  for (const box of [first, second]) Object.assign(box, { autocapitalize: 'none', translate: false, spellcheck: false })
  // The field is too short for eight words, so they are also written out.
  const words = element('p', '', 'words'), suggested = group('stack', element('p', 'Write these words down, with spaces:'), words)
  words.translate = false
  suggested.hidden = true
  suggested.setAttribute('role', 'status')
  const again = field('Repeat password', second)
  const suggest = button('Suggest one', () => {
    words.textContent = first.value = second.value = generatePassword()
    // As if it was typed, so that a problem with the old one goes.
    first.dispatchEvent(new Event('input', { bubbles: true }))
    suggested.hidden = false
    again.hidden = true // Nobody typed it, so there is nothing to check.
    reveal(true)
  })
  first.addEventListener('input', () => {
    if (again.hidden) second.value = '' // It is not the suggested one anymore.
    suggested.hidden = true
    again.hidden = false
  })
  const main = field('Password', first, 'At least ' + NEW_PASSWORD_MIN + ' characters'), box = group('with-show')
  first.replaceWith(box)
  box.append(first, show)
  main.append(group('row between', main.querySelector('.hint'), suggest))
  return {
    node: group('stack', main, suggested, again),
    // The checked password, or a problem to show.
    read() {
      const text = newPasswordProblem(first.value)
      if (text) { first.focus(); throw failure('PASSWORD', text) }
      if (first.value !== second.value) { second.focus(); throw failure('PASSWORD', 'The two passwords are not the same.') }
      return first.value
    },
  }
}
