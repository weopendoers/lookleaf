// What each ciphertext is bound to. It opens only in the place it was made for.
export const JPEG = 'image/jpeg'
export const lookContext = (journalId, id) => 'photo/' + journalId + '/' + id
export const smallContext = (journalId, id) => 'small-photo/' + journalId + '/' + id
export const chatContext = (journalId, conversation, id) => 'chat-photo/' + journalId + '/' + conversation + '/' + id
export const draftContext = (journalId, kind, id = '') => 'draft/' + journalId + '/' + kind + '/' + id
export const secretContext = (journalId, name) => 'secret/' + journalId + '/' + name
