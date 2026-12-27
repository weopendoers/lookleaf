// Before photos go to OpenAI: what is sent and what it costs. Chat asks the
// same way, and one setting turns both questions off.
import { estimateText } from '../../ai/models.mjs'
import { OPENAI_KEEPS } from '../../ai/notice.mjs'
import { button, checkbox, element, group } from '../../ui.mjs'
import { photosText } from './words.mjs'

// Resolves to {send, askAgain}.
export function askToSend({ count, cost, text }, signal) {
  return new Promise(resolve => {
    const dialog = element('dialog'), title = element('h2', 'Send ' + photosText(count) + ' to OpenAI?')
    const again = checkbox('Don’t ask again', false)
    title.id = 'send-title'
    dialog.setAttribute('aria-labelledby', title.id)
    dialog.append(title, element('p', (count === 1 ? 'A smaller copy of the photo goes' : 'Smaller copies go') + ' to OpenAI, the company behind the AI, with your words:'),
      element('p', '“' + text.replaceAll(' = ', '\u00a0=\u00a0') + '”', 'lead trend-quote'),
      element('p', 'OpenAI charges your account. ' + estimateText(cost) + '. Dates and notes stay here.'),
      element('p', OPENAI_KEEPS, 'hint'),
      again.row, group('row', button('Send', () => dialog.close('send'), 'primary'), button('Not now', () => dialog.close())))
    dialog.addEventListener('close', () => { dialog.remove(); resolve({ send: dialog.returnValue === 'send', askAgain: !again.box.checked }) })
    signal.addEventListener('abort', () => dialog.close(), { once: true })
    document.body.append(dialog)
    dialog.showModal()
    // Not on Send: a held Enter key would press it before anyone has read this.
    title.tabIndex = -1
    title.focus()
  })
}
