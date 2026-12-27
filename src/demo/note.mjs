// What the demo shows where something needs a journal of one's own, such as an
// answer from AI. app.demo is there only in the demo.
import { button, element, group } from '../ui.mjs'

// example: 'chat' or 'picture', to show a finished one. cancel: closes the note.
export function demoNote({ demo, go, startOwn }, text, { example, cancel } = {}) {
  return group('notice stack', element('p', text), group('row', button('Start my journal', startOwn, 'primary'),
    example && button('See an example', () => go('conversation', { id: demo.examples[example] })), cancel && button('Not now', cancel)))
}
