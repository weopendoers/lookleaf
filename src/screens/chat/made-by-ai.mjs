// A picture made by AI, next to the photo it was made from.
import { AI_NOTE } from '../../ai/pictures.mjs'
import { button, element, group } from '../../ui.mjs'

const ANOTHER = 'Try another'

// The original and what AI made of it stay together, so that nobody takes the
// result for a photo. On a phone the result is the answer, large, and a button on
// it shows the original in the same place. On a wide screen they are side by side.
// figure: draws one photo, see message.mjs. number(photo): its name, or nothing.
export function madeByAI(view, photos, figure, { number }) {
  const node = group('made-by-ai result'), changed = photos.some(photo => photo.from)
  const before = [...new Set(photos.map(photo => photo.from))].map(id => id && view.find(id)).filter(Boolean)
  const drawn = (photo, text, alt) => {
    const name = number(photo), shown = figure(view, photo, name, alt, { again: true })
    // On a phone the button above says which one it is.
    if (text || name) shown.querySelector('.picture').append(element('span', [text, name].filter(Boolean).join(' · '), 'label notch'))
    return shown
  }
  const save = (photo, text, kind) => !photo.look && view.saver(photo, text, 'act i-save ' + kind)
  const originals = before.map(photo => drawn(photo, 'Before', 'The original photo')), results = photos.map(photo => drawn(photo, before.length && 'After', 'Picture made by AI'))
  node.append(...originals, ...results)
  if (originals.length) {
    let original = false
    const show = () => {
      for (const item of originals) { item.classList.add('before'); item.classList.toggle('away', !original) }
      for (const item of results) item.classList.toggle('away', original)
      node.classList.toggle('originals', original)
      node.classList.toggle('result', !original)
      turn.textContent = original ? 'Show result' : 'Show original'
    }
    const turn = button('', () => { original = !original; show() }, 'turn notch top')
    show()
    node.append(turn)
  }
  // What people do next, in one row. Another one starts from the original again.
  const [made] = photos, tools = [button(ANOTHER, event => view.another(made, event.currentTarget), 'act ' + (changed ? 'i-hanger' : 'i-idea')),
    save(made, 'Save to Journal', 'made'), ...before.map(photo => save(photo, 'Save original', 'original')),
    button('Ask about it', event => view.askAbout(made, event.currentTarget), 'act i-ask')].filter(Boolean)
  return group('stack', node, group('acts tall made-tools', ...tools), element('p', changed ? AI_NOTE : 'Not a guide to fit.', 'hint'))
}
