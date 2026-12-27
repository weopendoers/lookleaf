// The looks of one day, if there are several.
import { listLooks } from '../../journal/edit.mjs'
import { button, element, group } from '../../ui.mjs'
import { createPictures } from '../pictures.mjs'
import { cardKey, createLooks, lookCard } from './browse.mjs'
import { fullDate } from './month.mjs'

export function day(root, app) {
  const { store, drive, signal, params: { date }, go, back } = app, pictures = createPictures(app), none = group('empty', element('p', 'No looks on this day.'))
  const looks = createLooks({ key: cardKey, titles: false, make: look => lookCard(look, pictures, () => go('look', { id: look.id })) })
  function show() {
    const here = listLooks(store.get()).filter(look => look.date === date)
    looks.show(here)
    none.hidden = Boolean(here.length)
  }
  root.append(button('Journal', () => back(), 'quiet back'), element('h1', fullDate(date), 'date'), none, looks.node, button('Add a look', () => go('add', { date }), 'i-plus'))
  store.subscribe(show, signal)
  drive.subscribe(({ status }) => { if (status === 'saved') pictures.retry() }, signal)
  show()
}
