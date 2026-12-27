// The Chat tab, home of the app.
import { chats } from './chats.mjs'
import { conversation } from './conversation.mjs'
import { home } from './home.mjs'

// For Add a look: await handOver(app, photos), then go('chat').
export { handOver } from './unfinished.mjs'
export const routes = {
  chat: { title: 'Chat', tab: 'chat', mount: home },
  chats: { title: 'Past chats', tab: 'chat', mount: chats },
  conversation: { title: 'Conversation', tab: 'chat', mount: conversation },
}
