// The Google sign-in while no journal is open yet.
import { beginGoogle, renewGoogle } from '../drive/google.mjs'
import { button, group, hint, run } from '../ui.mjs'

// A sign-in lasts an hour, and somebody may think long about a password. Then
// this gets a new one. google changes in place, for whoever uses it next.
export async function keepFresh({ google, client, signal }) {
  const { connection, ticket } = google
  if (connection.expires < Date.now() + 60_000 && ticket) Object.assign(google, await renewGoogle(client, ticket, connection.accountId, signal))
}
// Who is signed in, and the way to somebody else or to a new sign-in.
export function accountLine({ google, client }, report, text = 'Signed in as ') {
  const other = button('Change account', () => run(other, 'Opening Google…', report, () => beginGoogle(client, 'entry')), 'quiet')
  return group('row account', hint(text + google.connection.email + '.'), other)
}
