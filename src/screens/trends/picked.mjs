// The look behind the chosen point, large. All of it is also in the list below.
import { button, dateText, element, group } from '../../ui.mjs'
import { meaningText, sourceText } from './words.mjs'

export function pickedLook({ pictures, open }) {
  const node = group('trend-picked'), frames = new Map()
  // The same element for the same photo, so that it does not blink.
  function frame(photo) {
    if (!frames.has(photo.id)) frames.set(photo.id, pictures.frame(photo, ''))
    return frames.get(photo.id)
  }
  return { node, show({ rating, photo, date, look }, standard) {
    const figure = element('p', '', 'trend-figure'), meaning = meaningText(rating, standard), picture = frame(photo)
    const large = button('', () => open(look), 'trend-photo')
    picture.querySelector('.notch')?.remove()
    picture.append(element('span', String(Number(date.slice(8))), 'notch'))
    large.setAttribute('aria-label', 'Open look from ' + dateText(date))
    large.append(picture)
    figure.append(element('span', String(rating.value)), ' of 5')
    node.replaceChildren(large, group('trend-about', figure, meaning && element('p', meaning, 'trend-meaning'),
      element('p', dateText(date, { dateStyle: 'long' })), element('p', sourceText(rating), 'hint')))
  } }
}
