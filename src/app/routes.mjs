// Every screen, by the name used in app.go(name). Each folder owns its names.
import { routes as chat } from '../screens/chat/index.mjs'
import { routes as capture } from '../screens/capture/index.mjs'
import { routes as journal } from '../screens/journal/index.mjs'
import { routes as settings } from '../screens/settings/index.mjs'
import { routes as trends } from '../screens/trends/index.mjs'

// Where an opened journal starts.
export const HOME = 'chat'
export const routes = { ...chat, ...capture, ...journal, ...settings, ...trends }
