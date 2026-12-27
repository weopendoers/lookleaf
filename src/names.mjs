// Every name this app writes to a browser or to Google Drive. Other OpenDoers
// apps can share a browser or a Drive with it, so no name may be reused there.
// Changing one makes existing journals unreadable or invisible.
export const ORIGIN = 'https://lookleaf.weopendoers.org'
export const SITE = 'https://weopendoers.org/'
export const FEEDBACK = 'weopendoers@gmail.com'
export const VAULT_DATABASE = 'lookleaf-vault'
export const RELOAD_DATABASE = 'lookleaf-reload'
export const RELOAD_SLOT = 'lookleaf-reload'
export const SIGN_IN_SLOT = 'lookleaf-sign-in'
export const BACKUP_REMINDER = 'backup-reminder' // a vault secret: true once it was shown or a backup was made
export const DEVICE_OFFER = 'device-offer' // a vault secret: true once unlocking with this device was offered
export const JOURNAL_VIEW = 'journal-view' // a vault secret: 'calendar' or 'list', as it was left on this device
export const DRIVE_SETTINGS = 'drive' // a vault secret: {on, …} once sync was set up
export const CHANNEL = 'lookleaf-journal'
export const LOCKS = {
  setup: 'lookleaf-setup',
  sync: id => 'lookleaf-sync-' + id,
  folders: 'lookleaf-drive-folders',
  trend: id => 'lookleaf-trend-' + id,
}
// Authenticated encryption context. The purpose and IDs follow it.
export const CONTEXT = 'lookleaf/v1/'
export const FILE_MAGIC = 'LOOKLF1\n'
export const FILE_EXTENSION = '.lookleaf'
export const DRIVE = {
  publisher: 'OpenDoers', app: 'Lookleaf', journal: 'Journal', photos: 'Photos',
  key: 'lookleaf', // the private appProperties key on every file
}
