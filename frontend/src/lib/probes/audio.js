import { fromError, unavailable, withTimeout } from '../availability'
import { sha256Hex } from '../crypto'
import { classifyStability, compareSamples } from '../stability'

const SAMPLE_RATE = 44100
const LENGTH = 5000
const RENDER_TIMEOUT_MS = 5000

const Offline = () => window.OfflineAudioContext || window.webkitOfflineAudioContext

function startRendering(ctx) {
  return new Promise((resolve, reject) => {
    // Older WebKit only fires oncomplete; modern engines also return a promise.
    ctx.oncomplete = (e) => resolve(e.renderedBuffer)
    const p = ctx.startRendering()
    if (p && typeof p.then === 'function') p.then(resolve, reject)
  })
}

async function renderFingerprint() {
  const ctx = new (Offline())(1, LENGTH, SAMPLE_RATE)
  const osc = ctx.createOscillator()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(10000, 0)
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.setValueAtTime(-50, 0)
  comp.knee.setValueAtTime(40, 0)
  comp.ratio.setValueAtTime(12, 0)
  comp.attack.setValueAtTime(0, 0)
  comp.release.setValueAtTime(0.25, 0)
  osc.connect(comp)
  comp.connect(ctx.destination)
  osc.start(0)
  const buffer = await withTimeout(startRendering(ctx), RENDER_TIMEOUT_MS, 'Offline audio rendering')
  // The compressor's output in this window depends on the engine's float math.
  const tail = buffer.getChannelData(0).slice(4500, 5000)
  let sum = 0
  for (const v of tail) sum += Math.abs(v)
  return { sum, tail }
}

// Known answers:
//  (a) values written into an AudioBuffer must read back bit-identical;
//  (b) a constant 0.25 signal passed straight to the destination must render as exactly 0.25
//      (0.25 is exactly representable in float32, and no processing node is involved).
const KAT_LEN = 1024
const katValue = (i) => Math.fround((i % 64) / 64 - 0.5)

export async function audioKnownAnswer() {
  const ctx = new (Offline())(1, KAT_LEN, SAMPLE_RATE)
  const buf = ctx.createBuffer(1, KAT_LEN, SAMPLE_RATE)
  const written = new Float32Array(KAT_LEN)
  for (let i = 0; i < KAT_LEN; i++) written[i] = katValue(i)
  buf.copyToChannel(written, 0)
  const roundTrip = compareSamples(buf.getChannelData(0), katValue, KAT_LEN)

  const constant = ctx.createBuffer(1, KAT_LEN, SAMPLE_RATE)
  constant.getChannelData(0).fill(0.25)
  const src = ctx.createBufferSource()
  src.buffer = constant
  src.connect(ctx.destination)
  src.start(0)
  const rendered = await withTimeout(startRendering(ctx), RENDER_TIMEOUT_MS, 'Known-answer audio rendering')
  const passThrough = compareSamples(rendered.getChannelData(0), () => 0.25, KAT_LEN)

  return {
    ok: roundTrip.ok && passThrough.ok,
    mismatched: roundTrip.mismatched + passThrough.mismatched,
    total: roundTrip.total + passThrough.total,
    maxDelta: Math.max(roundTrip.maxDelta, passThrough.maxDelta),
    parts: { roundTrip, passThrough },
  }
}

async function contextProperties() {
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return unavailable('AudioContext is not supported')
  let ctx
  try {
    ctx = new Ctx()
    return {
      sampleRate: ctx.sampleRate,
      baseLatency: ctx.baseLatency ?? unavailable('baseLatency is not reported by this browser'),
      outputLatency: ctx.outputLatency ?? unavailable('outputLatency is not reported by this browser'),
      maxChannelCount: ctx.destination.maxChannelCount,
      state: ctx.state,
    }
  } catch (e) {
    return fromError(e, 'AudioContext')
  } finally {
    // Closing can reject if the context never started; that does not affect the values read above.
    ctx?.close?.().catch((e) => console.warn('AudioContext.close failed', e))
  }
}

export async function probeAudio() {
  if (!Offline()) return { supported: false, reason: 'OfflineAudioContext is not supported in this browser' }
  const a = await renderFingerprint()
  const b = await renderFingerprint()
  const hash = await sha256Hex(a.tail)
  const repeatIdentical = hash === (await sha256Hex(b.tail))
  let knownAnswer
  try {
    knownAnswer = await audioKnownAnswer()
  } catch (e) {
    knownAnswer = { ok: null, error: fromError(e, 'Known-answer test').reason }
  }
  return {
    supported: true,
    sum: a.sum,
    hash,
    repeatIdentical,
    knownAnswer,
    verdict: classifyStability({ repeatIdentical, knownAnswer }),
    preview: Array.from(a.tail.slice(0, 120)),
    context: await contextProperties(),
  }
}
