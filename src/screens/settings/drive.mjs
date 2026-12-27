// The state of Drive sync, and what the person can do about it.
import { demoNote } from '../../demo/note.mjs'
import { alwaysEncrypted, folderOffer, photoKinds } from '../../drive/choices.mjs'
import { beginGoogle } from '../../drive/google.mjs'
import { openRemote } from '../../drive/remote.mjs'
import { allPhotos, preference } from '../../journal/edit.mjs'
import { button, element, field, form, group, hint, input, problem, run, submit, timeText } from '../../ui.mjs'

export function driveSection(app) {
  if (app.demo) return demoNote(app, 'A journal of your own can sync through your Google Drive.')
  const { drive, vault, store, client, signal, ask, say, reopen, hold, leave } = app
  const root = group('stack')
  root.setAttribute('aria-live', 'polite')
  const report = problem()
  const google = text => { const node = button(text, () => run(node, 'Opening Google…', report, () => leave(() => beginGoogle(client, 'settings'))), 'primary'); return node }
  const work = (text, working, action, style) => { const node = button(text, () => run(node, working, report, action), style); return node }
  const turnOff = () => work('Turn off sync', '', async () => {
    if (await ask({ title: 'Turn off sync on this device?', text: ['Your journal stays here and in Google Drive. New changes stay on this device.', 'To end all access, also remove Lookleaf in your Google account.'],
      confirm: 'Turn off sync' })) await drive.disconnect()
  })
  const by = state => 'Connected as ' + state.email + '.'

  function off() {
    return [element('p', 'Use your journal on all your devices. Lookleaf sees only files it made or you chose.'), google('Connect Google Drive')]
  }
  function setup(state) {
    const photos = photoKinds('ordinary'), folder = !state.hasFolder && folderOffer(() => drive.chooseFolder())
    const start = work('Start sync', 'Starting…', () => drive.enable({ photos: state.photos ?? photos.value }), 'primary')
    const cancel = button('Cancel', () => drive.cancelSetup())
    const fresh = [photos.node, hint(alwaysEncrypted), folder].filter(Boolean)
    if (state.found === 'same') return [element('p', 'Signed in as ' + state.email + '. This journal is already in your Drive.'),
      ...(state.photos ? [folder].filter(Boolean) : fresh),
      group('row', start, cancel)]
    if (state.found === 'none') return [element('p', 'Signed in as ' + state.email + '.'), ...fresh, group('row', start, cancel)]
    const separate = work('Keep them separate', 'Starting…', () => drive.enable({ photos: photos.value, apart: true }))
    return other(state, 'This Drive already holds another Lookleaf journal', [...fresh, separate], cancel)
  }
  // Two journals in one Drive. Only the password of the other one can open it.
  function other(state, what, apart, away) {
    const password = input('password', { autocomplete: 'off', maxLength: 256 }), combine = submit('Combine journals'), [found] = state.journals
    // Nobody was asked yet how Drive keeps the photos of this journal, and only
    // the password shows how the other one does.
    const photos = !preference(store.get(), 'drivePhotos') && allPhotos(store.get()).length > 0 &&
      element('p', 'If it keeps ordinary pictures in Drive, yours are saved that way too. Anyone in your Google account can open them.')
    const separate = element('details')
    separate.append(element('summary', 'Keep them separate'), hint('Both stay in Drive as they are.'), ...apart)
    return [element('p', what + ', last saved ' + timeText(found.saved) + '.', 'notice'), hint(by(state) + ' Your journal is safe on this device.'),
      form(() => run(combine, 'Combining…', report, async () => {
        const release = hold('Wait until the journals are combined.')
        try {
          const syncs = state.status === 'stopped', session = drive.session(), copy = await openRemote(await drive.cloud(), found, password.value)
          if (preference(store.get(), 'drivePhotos') === 'encrypted' && preference(copy.journal, 'drivePhotos') !== 'encrypted' &&
            !await ask({ title: 'Keep photos as ordinary pictures?', text: 'You chose encrypted photos here. The other journal keeps ordinary pictures in Google Drive, and your photos would become ordinary there too. You can change that later in Settings.', confirm: 'Combine journals' })) return
          if (syncs) await drive.beforeJoin()
          await reopen(await vault.joinWith(copy), { ...!syncs && { google: session, enable: true }, start: 'journal' })
        } finally { release() }
        say('The journals are now one. Use the password you just entered.')
      }), element('p', 'All looks in one journal. The password of the other journal then opens it.'),
      field('Password of the other journal', password), ...photos ? [photos] : [], group('row', combine, away)), separate]
  }
  function syncing(state) {
    const progress = state.step === 'photos' ? 'Syncing photo ' + Math.min(state.done + 1, state.total) + ' of ' + state.total + '…' : 'Syncing…'
    return [element('p', progress), hint(by(state))]
  }
  function saved(state) {
    return [element('p', 'Synced ' + timeText(state.at) + '.'),
      state.waiting && element('p', (state.waiting === 1 ? '1 photo is missing. Open Lookleaf on your other device to send it.' : state.waiting + ' photos are missing. Open Lookleaf on your other device to send them.'), 'notice'),
      state.unreadable && element('p', 'A journal file in your Drive is damaged and was skipped. Nothing was deleted.', 'notice'),
      hint(by(state)), element('p', 'Files are in My Drive › OpenDoers › Lookleaf. Delete looks here, not there.'),
      group('row', work('Sync now', '', () => drive.sync()), turnOff()), state.ownFolder && otherFolder()]
  }
  // Rarely needed: Google hides an OpenDoers folder that another app made.
  const otherFolder = () => group('row', work('Use my OpenDoers folder', 'Working…', async () => { await drive.chooseFolder(); say('Lookleaf is now in the OpenDoers folder you chose.') }, 'quiet'))
  const waiting = state => [element('p', state.message ?? 'Sync starts soon.', 'notice'), element('p', by(state) + ' Your journal is safe on this device.'),
    group('row', work('Try now', '', () => drive.sync()), turnOff())]
  function stopped(state) {
    if (state.code === 'TWO_JOURNALS') {
      return other(state, 'Another device started a journal in this Google Drive too', [work('Keep them separate', 'Starting…', () => drive.keepApart())], turnOff())
    }
    const inDrive = element('a', 'Open Google Drive')
    Object.assign(inDrive, { href: state.folder ? 'https://drive.google.com/drive/folders/' + encodeURIComponent(state.folder) : 'https://drive.google.com/drive/my-drive', target: '_blank', rel: 'noopener noreferrer' })
    const actions = {
      DRIVE_SIGN_IN: [google('Connect again')],
      FOLDER_TRASHED: [work('Put the folder back', 'Working…', () => drive.useFolderFromTrash(), 'primary'), work('Make a new folder', 'Working…', () => drive.makeNewFolder())],
      FOLDER_MISSING: [work('Make a new folder', 'Working…', () => drive.makeNewFolder(), 'primary')],
      FOLDER_ACCESS: [work('Choose the folder', 'Working…', () => drive.chooseFolder(), 'primary')],
      NEWER_FORMAT: [button('Check for updates', () => app.go('settings-about'), 'primary')],
    }[state.code] ?? [work('Try again', '', () => drive.sync(), 'primary')]
    const more = {
      FOLDER_TRASHED: 'Your journal is safe on this device. Put the folder back to go on as before. A new folder gets everything that is on this device, and the old one stays in the Trash.',
      FOLDER_MISSING: 'Your journal is safe on this device. A new folder gets everything that is here.',
    }[state.code] ?? by(state) + ' Your journal is safe on this device.'
    const byHand = ['FOLDER_MOVED', 'FOLDER_SHARED', 'FOLDER_TWICE'].includes(state.code)
    return [element('p', state.message, 'notice'), element('p', more), byHand && group('row', inDrive), group('row', ...actions, turnOff())]
  }

  let last
  function show(state) {
    // Progress changes only the text, so that buttons keep the focus.
    if (state.status === 'syncing' && last === 'syncing') { root.querySelector('p').textContent = syncing(state)[0].textContent; return }
    last = state.status
    report.clear()
    root.replaceChildren(...{ off, setup, syncing, saved, waiting, stopped }[state.status](state).filter(Boolean), report.node)
  }
  drive.subscribe(show, signal)
  show(drive.state)
  return root
}
