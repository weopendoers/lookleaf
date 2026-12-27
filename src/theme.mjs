// The color themes. style.css has their colors, theme.js shows the choice
// before anything is drawn and keeps it on this device, outside the journal.
export const THEMES = [
  { id: 'teal', name: 'Teal' }, // the default
  { id: 'berry', name: 'Berry' },
  { id: 'cobalt', name: 'Cobalt' },
  { id: 'camel', name: 'Camel' },
  { id: 'ink', name: 'Ink' },
]
export const MODES = [
  { id: 'auto', name: 'Automatic' }, // the default, as the device is set
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
]
const known = (list, id) => (list.find(item => item.id === id) ?? list[0]).id

// What is shown for a choice. Anything unknown becomes the default.
export const readTheme = value => ({ theme: known(THEMES, value?.theme), mode: known(MODES, value?.mode) })
export function currentTheme() {
  const [theme, mode] = globalThis.lookleafTheme.get().split(' ')
  return readTheme({ theme, mode })
}
// Shows and keeps a choice at once, in all open tabs. What is left out stays as it is.
export function applyTheme(change) {
  const choice = readTheme({ ...currentTheme(), ...change })
  globalThis.lookleafTheme.set(choice.theme + ' ' + choice.mode)
  return choice
}
// While the demo is open, a choice is shown but not kept on this device.
export const tryThemes = on => globalThis.lookleafTheme.trial(on)
