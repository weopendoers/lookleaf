import { day } from './day.mjs'
import { list } from './list.mjs'
import { look } from './look.mjs'
export { pickLooks } from './pick.mjs'
export { journalSwitch } from './switch.mjs'

export const routes = {
  journal: { title: 'Journal', tab: 'journal', mount: list },
  day: { title: 'Day', tab: 'journal', mount: day },
  look: { title: 'Look', tab: 'journal', mount: look },
}
