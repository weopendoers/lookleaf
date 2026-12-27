// The few Google Drive calls this app makes. It knows nothing about journals.
// Requests are never repeated here. Sync lists what exists before it writes.
import { sha256 } from '../vault/crypto.mjs'
import { failure } from '../journal/model.mjs'

const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
export const FOLDER = 'application/vnd.google-apps.folder'
const FIELDS = 'id,name,parents,mimeType,ownedByMe,shared,trashed,explicitlyTrashed,appProperties,size,sha256Checksum,createdTime'
const MULTIPART_MAX = 5_000_000 // Google's limit for an upload in one request
const isFileId = value => typeof value === 'string' && /^[\w-]+$/.test(value)
const unexpected = () => failure('DRIVE', 'Google Drive gave an unexpected answer. Try again later.')

// Google's own messages can hold private details, so only known reasons count.
async function explain(response) {
  const { status } = response
  let reasons = []
  try { reasons = ((await response.json()).error?.errors ?? []).map(error => error?.reason) } catch { /* Not JSON. */ }
  if (status === 507 || reasons.includes('storageQuotaExceeded')) return failure('DRIVE_FULL', 'Your Google Drive is full. Free up space there, then sync again.')
  if (status === 429 || reasons.some(reason => /LimitExceeded$/.test(reason ?? ''))) return failure('DRIVE_BUSY', 'Google Drive is busy. Sync will try again soon.')
  if (status === 403) return failure('DRIVE_DENIED', 'Google Drive refused access to a file. Check its sharing in Drive, or connect again.')
  if (status === 404) return failure('DRIVE_MISSING', 'A file is missing in Google Drive. Sync again.')
  if (status >= 500) return failure('DRIVE_BUSY', 'Google Drive is not available right now. Sync will try again soon.')
  return failure('DRIVE', 'Google Drive could not finish this. Try again later.')
}

export function createCloud(token, signal, request = (...input) => fetch(...input)) {
  async function call(url, options = {}, read = response => response.json(), timeout = 45_000) {
    signal.throwIfAborted()
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
    try {
      const response = await request(url, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token },
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: deadline })
      if (response.status === 401) throw failure('DRIVE_SIGN_IN', 'Connect Google Drive again to keep syncing.')
      if (!response.ok) throw await explain(response)
      const result = await read(response)
      signal.throwIfAborted()
      return result
    } catch (error) {
      signal.throwIfAborted()
      if (error.code && typeof error.code === 'string') throw error
      throw failure('DRIVE_OFFLINE', 'Could not reach Google Drive. Sync will try again when you are online.')
    }
  }
  const one = (id, query = {}) => FILES + '/' + encodeURIComponent(id) + '?' + new URLSearchParams({ fields: FIELDS, ...query })
  const change = (id, value) => call(one(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
  // A file that is already gone counts as deleted.
  const gone = error => { if (error.code !== 'DRIVE_MISSING') throw error }

  return {
    async find(query, { trashed = false } = {}) {
      const params = new URLSearchParams({ q: 'trashed = ' + trashed + ' and (' + query + ')', corpora: 'user', spaces: 'drive', pageSize: '1000',
        fields: 'nextPageToken,incompleteSearch,files(' + FIELDS + ')' })
      const files = [], seen = new Set()
      for (;;) {
        const page = await call(FILES + '?' + params)
        if (!Array.isArray(page?.files) || page.incompleteSearch || !page.files.every(file => isFileId(file?.id))) throw unexpected()
        files.push(...page.files)
        const next = page.nextPageToken
        if (!next) return files
        if (seen.has(next)) throw unexpected()
        seen.add(next)
        params.set('pageToken', next)
      }
    },
    get: id => call(one(id)),
    async createFolder(name, parent, appProperties) {
      const folder = await call(FILES + '?' + new URLSearchParams({ fields: FIELDS }), { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parents: [parent], mimeType: FOLDER, appProperties }) })
      if (!isFileId(folder?.id)) throw unexpected()
      return folder
    },
    // Resolves only when Drive confirms the exact bytes.
    async upload({ name, parent, mimeType, appProperties }, blob) {
      const metadata = JSON.stringify({ name, parents: [parent], mimeType, appProperties }), timeout = 60_000 + Math.ceil(blob.size / 25)
      let file
      if (blob.size <= MULTIPART_MAX) {
        const boundary = 'lookleaf-' + crypto.randomUUID()
        file = await call(UPLOAD + '?' + new URLSearchParams({ uploadType: 'multipart', fields: FIELDS }), { method: 'POST',
          headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
          body: new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`, metadata,
            `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`, blob, `\r\n--${boundary}--\r\n`]) }, undefined, timeout)
      } else {
        const address = await call(UPLOAD + '?' + new URLSearchParams({ uploadType: 'resumable', fields: FIELDS }), { method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(blob.size) },
          body: metadata }, response => response.headers.get('Location'))
        if (!address?.startsWith(UPLOAD + '?')) throw unexpected()
        file = await call(address, { method: 'PUT', headers: { 'Content-Type': mimeType, 'Content-Range': `bytes 0-${blob.size - 1}/${blob.size}` }, body: blob },
          undefined, timeout)
      }
      if (!isFileId(file?.id) || file.sha256Checksum !== await sha256(blob)) throw unexpected()
      return file
    },
    async download({ id, size, sha256Checksum }, max) {
      const expected = Number(size)
      if (!(expected > 0 && expected <= max)) throw failure('CORRUPT', 'A file in Google Drive has an unexpected size.')
      const blob = await call(one(id, { alt: 'media' }), {}, response => response.blob(), 60_000 + Math.ceil(expected / 25))
      if (blob.size !== expected || await sha256(blob) !== sha256Checksum) throw failure('CORRUPT', 'A file in Google Drive is damaged.')
      return blob
    },
    move: (id, from, to) => call(one(id, { ...from && { removeParents: from }, addParents: to }), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    trash: id => change(id, { trashed: true }).catch(gone),
    restore: id => change(id, { trashed: false }),
    remove: id => call(FILES + '/' + encodeURIComponent(id), { method: 'DELETE' }, () => {}).catch(gone),
  }
}
