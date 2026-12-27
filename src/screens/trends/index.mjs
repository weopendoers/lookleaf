import { edit } from './edit.mjs'
import { list } from './list.mjs'
import { trend } from './trend.mjs'

export const routes = {
  trends: { title: 'Trends', tab: 'journal', mount: list },
  trend: { title: 'Trend', tab: 'journal', mount: trend },
  'trend-edit': { title: 'Trend', tab: 'journal', mount: edit },
}
