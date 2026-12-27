// The color theme and light or dark. A tap shows it at once. The choice belongs
// to this device: the first live versions cannot open a journal that holds it.
import { MODES, THEMES, applyTheme, currentTheme } from '../../theme.mjs'
import { element, group, input, rows, switcher } from '../../ui.mjs'

export function appearance({ signal }) {
  const chosen = currentTheme()
  const themes = element('fieldset', '', 'themes')
  themes.append(element('legend', 'Color theme'), group('dots', ...THEMES.map(({ id, name }) => {
    const dot = element('label'), radio = input('radio', { name: 'theme', value: id, checked: id === chosen.theme })
    dot.dataset.theme = id
    dot.title = name
    radio.setAttribute('aria-label', name)
    radio.addEventListener('change', () => applyTheme({ theme: id }))
    dot.append(radio)
    return dot
  })))
  const modes = switcher('Light or dark', ['light', 'dark', 'auto'].map(value => ({ value, text: MODES.find(({ id }) => id === value).name })), chosen.mode, mode => applyTheme({ mode }))
  // Another tab changed it. theme.js has already taken it over.
  addEventListener('storage', () => {
    const { theme, mode } = currentTheme()
    themes.querySelector('[value="' + theme + '"]').checked = true
    modes.set(mode)
  }, { signal })
  return rows('Appearance', themes, modes.node)
}
