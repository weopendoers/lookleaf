// Open a journal that this Drive already holds, before this browser has it.
import { failure } from '../journal/model.mjs'
import { openCopy } from '../vault/vault.mjs'
import { downloadJournal } from './sync.mjs'

// journal: one item from listJournals. Its newest readable file wins. Sync
// merges any other files right after.
export async function openRemote(cloud, { files }, password) {
  let problem = failure('CORRUPT', 'The journal in Google Drive cannot be read.')
  for (const file of files) {
    try { return await openCopy(await downloadJournal(cloud, file), password) }
    catch (error) {
      if (!['AUTH', 'CORRUPT', 'INVALID_FILE', 'INVALID_JOURNAL', 'DRIVE_MISSING'].includes(error.code)) throw error
      // A wrong password matters more than a damaged older file.
      if (problem.code !== 'AUTH') problem = error
    }
  }
  throw problem
}
