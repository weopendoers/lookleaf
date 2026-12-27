// The switch at the top of Journal between the looks and Trends. here: 'journal' or 'trends'.
import { button, group } from '../../ui.mjs'

export function journalSwitch({ go }, here) {
  const node = group('switch', ...[['journal', 'Looks'], ['trends', 'Trends']].map(([name, label]) => {
    const choice = button(label, () => { if (name !== here) void go(name, {}, { replace: true }) })
    if (name === here) choice.setAttribute('aria-current', 'page')
    return choice
  }))
  node.setAttribute('role', 'group')
  node.setAttribute('aria-label', 'Journal view')
  return node
}
