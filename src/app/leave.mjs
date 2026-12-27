// Runs on pages of this site other than the app. A pass for refreshing the
// journal is of no use there, so it goes at once.
import { dropReload } from './reload.mjs'

dropReload()
