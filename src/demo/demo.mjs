// Loaded only when somebody tries the demo.
import { sampleJournal } from './journal.mjs'
import { createDemoVault, demoDrive } from './vault.mjs'

// Returns the open vault and what app.mjs needs next to it.
export function openDemo() {
  const { journal, files, examples } = sampleJournal()
  return { vault: createDemoVault(journal, files), demo: { drive: demoDrive, examples } }
}
