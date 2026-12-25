import { fromError } from '../availability'
import { probeAudio } from './audio'
import { probeCanvas } from './canvas'
import { probeWebGL } from './webgl'

/** Run one sub-probe; a failure becomes a visible, explained error for that part only. */
function settle(name, promise) {
  return promise.then(
    (value) => value,
    (e) => {
      console.error(`[rendering] ${name} probe failed`, e)
      return { error: fromError(e, name).reason }
    },
  )
}

export async function probeRendering() {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto (crypto.subtle) is unavailable because this page is not a secure context. Open the lab over https:// or http://localhost to compute SHA-256 hashes.')
  }
  const [canvas, webgl, audio] = await Promise.all([settle('Canvas', probeCanvas()), settle('WebGL', probeWebGL()), settle('Audio', probeAudio())])
  return { canvas, webgl, audio }
}
