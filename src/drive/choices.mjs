// The questions about Google Drive, worded the same in setup and in Settings.
import { button, choices, element, group, hint, problem, run } from '../ui.mjs'

export const photoKinds = (value, onChange) => choices('Photos in Google Drive', [
  { value: 'ordinary', label: 'Ordinary pictures', hint: 'You can open them in Drive. So can anyone in your Google account.' },
  { value: 'encrypted', label: 'Encrypted', hint: 'Only your password opens them.' },
], value, onChange)
export const alwaysEncrypted = 'Notes and chats are always encrypted.'
// Google hides an OpenDoers folder that another app made. So this is asked when
// Lookleaf sees none. It names the apps, because few people know their folders.
export const FOLDER_QUESTION = 'Do you also use Hair Stills or Menumoir?'
export const FOLDER_REASON = 'If they save to this Google Drive, Lookleaf can use the same OpenDoers folder.'
// In Settings. Whoever just goes on gets a folder from Lookleaf. pick opens the choice.
export function folderOffer(pick) {
  const report = problem()
  const choose = button('Choose the folder', () => run(choose, '', report, async () => {
    await pick()
    node.replaceChildren(hint('Lookleaf goes inside the OpenDoers folder you chose.'))
  }))
  const node = group('stack', element('p', FOLDER_QUESTION), hint(FOLDER_REASON), group('row', choose), report.node)
  return node
}
