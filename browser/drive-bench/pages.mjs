// Plain stand-ins for the Google pages a person would use themselves.
import { FOLDER } from './drive.mjs';

export const esc = text => String(text).replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const size = bytes => bytes < 1024 * 1024 ? Math.max(bytes ? 1 : 0, Math.round(bytes / 1024)) + ' KB' :
  bytes < 1024 ** 3 ? (bytes / 1024 ** 2).toFixed(1) + ' MB' : (bytes / 1024 ** 3).toFixed(2) + ' GB';
const date = value => new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

export function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font:16px/1.5 system-ui;margin:0;color:#1f1f1f;background:#f8fafd}main{max-width:900px;margin:0 auto;padding:16px}
nav{display:flex;gap:16px;flex-wrap:wrap;padding:12px 16px;background:#fff;border-bottom:1px solid #ddd}
a{color:#0b57d0}ul{list-style:none;padding:0}li{background:#fff;border:1px solid #ddd;border-radius:8px;margin:8px 0;padding:12px;overflow-wrap:anywhere}
button{font:inherit;padding:8px 14px;border:1px solid #747775;border-radius:20px;background:#fff;color:#0b57d0;margin:4px 4px 4px 0}
button.main{background:#0b57d0;color:#fff}input,select{font:inherit;padding:8px;max-width:100%;box-sizing:border-box}form{display:inline}
small{color:#555;display:block}.card{background:#fff;border-radius:16px;padding:24px;max-width:460px;margin:32px auto}
.card form,.card button{display:block;width:100%}.notice{background:#e7f0fe;border-radius:8px;padding:10px}</style></head><body>${body}</body></html>`;
}

const hidden = fields => Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`).join('');
const post = (action, label, fields = {}, main) => `<form method="post" action="${action}">${hidden(fields)}<button${main ? ' class="main"' : ''}>${esc(label)}</button></form>`;

export function chooseAccount(drives, action, fields, reason = 'to continue to Lookleaf') {
  return page('Sign in – Google Accounts', `<div class="card"><h1>Choose an account</h1><p>${esc(reason)}</p>
    ${drives.map(drive => post(action, drive.name + ' · ' + drive.email, { ...fields, email: drive.email })).join('')}</div>`);
}

export function consent(drive, action, cancel, fields, { granular, folders }) {
  const picker = folders ? `<fieldset><legend>Select a folder</legend>${folders.map(file =>
    `<label><input type="radio" name="picked" value="${file.id}"> ${esc(file.name)}</label>`).join('<br>') || 'No folders in My Drive'}</fieldset>` : '';
  return page('Sign in – Google Accounts', `<div class="card"><h1>Lookleaf wants access to your Google Account</h1><p>${esc(drive.email)}</p>
    <form method="post" action="${action}">${hidden({ ...fields, email: drive.email })}
    ${granular ? '<label><input type="checkbox" name="allow" value="yes">' : '<p>'} See, edit, create and delete only the specific Google Drive files that you use with this app${granular ? '</label>' : '</p>'}
    ${picker}<button class="main">Continue</button></form><form method="post" action="${cancel}">${hidden(fields)}<button>Cancel</button></form></div>`);
}

const frame = (drive, title, body, notice) => page(title + ' – Google Drive', `<nav><strong>Google Drive</strong><a href="/drive/my-drive">My Drive</a>
  <a href="/drive/trash">Trash</a><a href="/drive/storage">Storage</a><a href="/account">Google Account</a><a href="/drive/switch">${esc(drive.email)}</a></nav>
  <main><h1>${esc(title)}</h1>${notice ? '<p class="notice" role="status">' + esc(notice) + '</p>' : ''}${body}</main>`);
const act = (file, action, label) => post('/drive/act', label, { id: file.id, action });

export function folder(drive, parent, notice) {
  const chain = parent ? drive.chain(parent).reverse() : [];
  const path = '<p><a href="/drive/my-drive">My Drive</a>' + chain.map(file => ` › <a href="/drive/folders/${file.id}">${esc(file.name)}</a>`).join('') + '</p>';
  const files = drive.children(parent?.id ?? drive.root).filter(file => !drive.trashed(file))
    .sort((a, b) => (b.mimeType === FOLDER) - (a.mimeType === FOLDER) || a.name.localeCompare(b.name));
  return frame(drive, parent?.name ?? 'My Drive', (chain.length ? path : '') + (files.length ? '<ul>' + files.map(file => `<li>
    ${file.mimeType === FOLDER ? '📁 <a href="/drive/folders/' + file.id + '">' + esc(file.name) + '</a>' : '📄 <a href="/drive/file/' + file.id + '">' + esc(file.name) + '</a>'}
    <small>${date(file.modifiedTime)}${file.bytes ? ' · ' + size(file.bytes.length) : ''}${drive.shared(file) ? ' · Shared' : ''}</small>
    <details><summary>More actions for ${esc(file.name)}</summary><form method="post" action="/drive/act">${hidden({ id: file.id, action: 'rename' })}
      <input name="value" aria-label="New name" value="${esc(file.name)}"><button>Rename</button></form><br>
      <a href="/drive/move/${file.id}">Move…</a> <form method="post" action="/drive/act">${hidden({ id: file.id, action: 'share' })}
      <input name="value" type="email" aria-label="Share with" placeholder="name@example.com"><button>Share</button></form>
      ${file.people.length ? act(file, 'unshare', 'Stop sharing') : ''}<br>${act(file, 'trash', 'Move to trash')}</details></li>`).join('') + '</ul>' : '<p>This folder is empty.</p>') +
    `<form method="post" action="/drive/act">${hidden({ id: parent?.id ?? drive.root, action: 'new' })}<input name="value" aria-label="Folder name" placeholder="Folder name"><button>New folder</button></form>`, notice);
}

export function trash(drive, notice) {
  const files = [...drive.files.values()].filter(file => file.trashedAt);
  return frame(drive, 'Trash', '<p>Items in trash are deleted forever after 30 days.</p>' + (files.length ? '<ul>' + files.map(file => `<li>
    ${file.mimeType === FOLDER ? '📁' : '📄'} ${esc(file.name)}<small>Moved to trash ${date(file.trashedAt)}</small>
    ${act(file, 'restore', 'Restore')}<a href="/drive/delete/${file.id}">Delete forever</a></li>`).join('') + '</ul><a href="/drive/delete/all">Empty trash</a>' : '<p>Trash is empty.</p>'), notice);
}

export const confirmDelete = (drive, file) => frame(drive, 'Delete forever?',
  `<p>${file ? '“' + esc(file.name) + '”' : 'Everything in trash'} will be deleted forever and you won’t be able to restore it.</p>
  ${post('/drive/act', 'Delete forever', { id: file?.id ?? 'all', action: 'delete' }, true)}<a href="/drive/trash">Cancel</a>`);

export const move = (drive, file) => frame(drive, 'Move “' + file.name + '”', '<ul><li>' + post('/drive/act', 'My Drive', { id: file.id, action: 'move', value: drive.root }) + '</li>' +
  [...drive.files.values()].filter(target => target.mimeType === FOLDER && !drive.trashed(target) && !drive.chain(target).includes(file))
    .map(target => '<li>' + post('/drive/act', drive.path(target), { id: file.id, action: 'move', value: target.id }) + '</li>').join('') + '</ul>');

export const storage = drive => frame(drive, 'Storage', `<p><strong>${size(drive.usage())}</strong> of ${size(drive.limit)} used</p>
  <p>Files in trash still count until they are deleted forever.</p>${drive.usage() >= drive.limit * .98 ? '<p class="notice">Your storage is full.</p>' : ''}
  ${drive.other ? '<p>Other files, Gmail and Photos: ' + size(drive.other) + ' ' + post('/drive/act', 'Free up space', { id: drive.root, action: 'free' }) + '</p>' : ''}`);

export const preview = (drive, file) => frame(drive, file.name, `<p>${date(file.modifiedTime)} · ${size(file.bytes.length)}</p>` +
  (file.mimeType === 'image/jpeg' ? `<img src="/drive/content/${file.id}" alt="${esc(file.name)}" style="max-width:100%;max-height:70vh">` : '<p>No preview available.</p>'));

export const account = (drive, notice) => frame(drive, 'Google Account', `<p>${esc(drive.name)} · ${esc(drive.email)}</p><h2>Third-party apps with account access</h2>` +
  (drive.granted ? `<p>Lookleaf · Has some access to Google Drive</p>${post('/account/revoke', 'Remove access to Lookleaf')}` : '<p>No apps have access.</p>'), notice);
