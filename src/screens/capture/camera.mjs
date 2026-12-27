// The camera on top of the screen. takePhoto resolves to a picture as a Blob,
// or null if the person closed it. It rejects with a message for people.
import { failure } from '../../journal/model.mjs'
import { button, element, group } from '../../ui.mjs'

export const hasCamera = () => Boolean(navigator.mediaDevices?.getUserMedia)

const problems = {
  NotAllowedError: 'Allow the camera in your browser settings, or choose a photo.',
  NotFoundError: 'There is no camera here. Choose a photo.',
  NotReadableError: 'Another app is using the camera. Close it there, or choose a photo.',
}
const cannot = error => failure('CAMERA', problems[error?.name] ?? 'The camera did not start. Try again, or choose a photo.')

function frameOf(video) {
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(cannot()), 'image/jpeg', 0.95))
    .finally(() => { canvas.width = canvas.height = 0 })
}

let facing = 'environment' // The side used last, until the page closes.
export function takePhoto(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve(null)
    const node = element('dialog', '', 'camera'), video = element('video'), status = element('p', 'Starting the camera…'), scope = new AbortController()
    let stream = null, turn = 0, result = null, wrong = null
    node.setAttribute('aria-label', 'Take a photo')
    video.muted = video.playsInline = true
    status.setAttribute('role', 'status')
    const stop = () => { for (const track of stream?.getTracks() ?? []) track.stop(); stream = video.srcObject = null }
    const fail = error => { wrong = cannot(error); node.close() }

    async function start() {
      const mine = ++turn
      stop()
      shutter.disabled = flip.disabled = true
      try {
        const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 2560 }, height: { ideal: 1920 } } })
        if (mine !== turn || !node.open) { for (const track of next.getTracks()) track.stop(); return }
        stream = next
        stream.getVideoTracks()[0].addEventListener('ended', () => { if (stream === next) fail() })
        video.srcObject = stream
        video.classList.toggle('mirror', facing === 'user')
        await video.play()
        if (mine !== turn || !node.open) return
        status.textContent = ''
        shutter.disabled = false
        shutter.focus()
        const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(item => item.kind === 'videoinput')
        flip.hidden = cameras.length < 2
        flip.disabled = false
      } catch (error) { if (mine === turn && node.open) fail(error) }
    }
    const shutter = button('', async () => {
      shutter.disabled = true
      try { result = await frameOf(video) } catch (error) { wrong = error }
      node.close()
    }, 'shutter')
    shutter.setAttribute('aria-label', 'Take photo')
    const flip = button('Flip', () => { facing = facing === 'user' ? 'environment' : 'user'; void start() })
    flip.setAttribute('aria-label', 'Flip camera')
    flip.hidden = true
    node.append(video, status, group('row', button('Close', () => node.close()), shutter, flip))
    node.addEventListener('close', () => {
      scope.abort()
      stop()
      node.remove()
      if (wrong) reject(wrong)
      else resolve(signal.aborted ? null : result)
    }, { once: true })
    signal.addEventListener('abort', () => node.close(), { signal: scope.signal })
    // Never keep the camera on in the background.
    document.addEventListener('visibilitychange', () => { if (document.hidden) node.close() }, { signal: scope.signal })
    document.body.append(node)
    node.showModal()
    void start()
  })
}
