// The way to the first screen, in the same place on every other screen of Chat.
import { button } from '../../ui.mjs'

export const newChat = go => button('New chat', () => go('chat'), 'quiet new i-new-chat')
