import { fromError } from '../availability'
import { sha256Hex } from '../crypto'
import { classifyStability, compareRgba } from '../stability'

const W = 300
const H = 96

function drawScene(ctx) {
  ctx.textBaseline = 'alphabetic'
  // Solid block + overlapping text exercises sub-pixel anti-aliasing.
  ctx.fillStyle = '#f60'
  ctx.fillRect(150, 4, 72, 22)
  ctx.fillStyle = '#069'
  ctx.font = '15px Arial, sans-serif'
  ctx.fillText('Cwm fjordbank glyphs vext quiz 😃', 4, 22)
  ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'
  ctx.font = 'italic 17px "Times New Roman", serif'
  ctx.fillText('Sphinx of black quartz ☃ 🧬 ✓', 6, 48)

  // Blending + curves: GPU/driver-specific rasterization.
  ctx.globalCompositeOperation = 'multiply'
  for (const [color, x, y] of [
    ['#f2f', 230, 52],
    ['#2ff', 258, 52],
    ['#ff2', 244, 74],
  ]) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, 18, 0, Math.PI * 2, true)
    ctx.closePath()
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'

  // Gradient + shadow blur: floating-point compositing paths.
  const g = ctx.createLinearGradient(0, 60, 200, 92)
  g.addColorStop(0, '#1e3a8a')
  g.addColorStop(0.5, '#e11d48')
  g.addColorStop(1, '#facc15')
  ctx.fillStyle = g
  ctx.shadowBlur = 6
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.beginPath()
  ctx.moveTo(8, 88)
  ctx.bezierCurveTo(60, 56, 120, 100, 196, 66)
  ctx.lineTo(196, 92)
  ctx.lineTo(8, 92)
  ctx.closePath()
  ctx.fill()
  ctx.shadowBlur = 0

  // Even-odd winding rule.
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)'
  ctx.beginPath()
  ctx.arc(282, 18, 12, 0, Math.PI * 2, true)
  ctx.arc(282, 18, 6, 0, Math.PI * 2, true)
  ctx.fill('evenodd')
}

function newContext(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    const e = new Error('canvas.getContext("2d") returned null — 2D canvas is disabled or unsupported')
    e.name = 'NotSupportedError'
    throw e
  }
  return { canvas, ctx }
}

function render() {
  const r = newContext(W, H)
  drawScene(r.ctx)
  return r
}

function renderEmoji() {
  const { canvas, ctx } = newContext(220, 40)
  ctx.font = '28px sans-serif'
  ctx.textBaseline = 'top'
  ctx.fillText('😀🫠🧑‍💻🏳️‍🌈🇺🇳', 2, 4)
  return canvas
}

// Known-answer reference: four opaque solid quadrants at integer coordinates.
// The 2D canvas spec requires these pixels to read back exactly in sRGB.
const KAT_SIZE = 32
const KAT_COLORS = [
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [17, 34, 51, 255],
]
const katExpected = (p) => {
  const x = p % KAT_SIZE
  const y = Math.floor(p / KAT_SIZE)
  return KAT_COLORS[(y < KAT_SIZE / 2 ? 0 : 2) + (x < KAT_SIZE / 2 ? 0 : 1)]
}

export function canvasKnownAnswer() {
  const { ctx } = newContext(KAT_SIZE, KAT_SIZE)
  const half = KAT_SIZE / 2
  KAT_COLORS.forEach(([r, g, b], i) => {
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.fillRect((i % 2) * half, Math.floor(i / 2) * half, half, half)
  })
  const data = ctx.getImageData(0, 0, KAT_SIZE, KAT_SIZE).data
  return compareRgba(data, katExpected, KAT_SIZE * KAT_SIZE)
}

function diffPixels(a, b) {
  const da = a.getImageData(0, 0, W, H).data
  const db = b.getImageData(0, 0, W, H).data
  let changed = 0
  for (let i = 0; i < da.length; i += 4) {
    if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2] || da[i + 3] !== db[i + 3]) changed++
  }
  return changed
}

function textMetrics() {
  const { ctx } = newContext(8, 8)
  const out = {}
  for (const [name, font, text] of [
    ['sans', '16px sans-serif', 'Cwm fjordbank glyphs'],
    ['serif', '16px serif', 'Cwm fjordbank glyphs'],
    ['mono', '16px monospace', 'Cwm fjordbank glyphs'],
    ['emoji', '16px sans-serif', '😃🧬🏳️‍🌈'],
  ]) {
    ctx.font = font
    const m = ctx.measureText(text)
    out[name] = {
      width: +m.width.toFixed(4),
      ascent: m.actualBoundingBoxAscent != null ? +m.actualBoundingBoxAscent.toFixed(4) : 'not reported',
      descent: m.actualBoundingBoxDescent != null ? +m.actualBoundingBoxDescent.toFixed(4) : 'not reported',
    }
  }
  return out
}

export async function probeCanvas() {
  let first
  let second
  let dataUrl
  let dataUrl2
  try {
    first = render()
    second = render()
    dataUrl = first.canvas.toDataURL('image/png')
    dataUrl2 = second.canvas.toDataURL('image/png')
  } catch (e) {
    // Drawing or read-back refused: report why instead of a hash.
    return { blocked: true, verdict: 'blocked', reason: fromError(e, 'Canvas read-back').reason }
  }

  // The fingerprint is the hash of the decoded pixels. The PNG produced by
  // toDataURL can contain encoder metadata that is not part of the rendering
  // (observed: Firefox adds a private "deBG" chunk that differs per session),
  // so its hash is reported separately and not used for comparisons.
  let changedPixels = null
  let opaque = null
  let pixelHash = null
  let pixelReadError = null
  try {
    changedPixels = diffPixels(first.ctx, second.ctx)
    const pixels = first.ctx.getImageData(0, 0, W, H).data
    pixelHash = await sha256Hex(pixels)
    opaque = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) opaque++
  } catch (e) {
    pixelReadError = fromError(e, 'getImageData').reason
  }

  let knownAnswer = null
  try {
    knownAnswer = canvasKnownAnswer()
  } catch (e) {
    knownAnswer = { ok: null, error: fromError(e, 'Known-answer test').reason }
  }

  const blank = opaque === 0
  // Compare pixels when they are readable; otherwise fall back to comparing the PNG output (reported as such).
  const repeatBasis = changedPixels === null ? 'png' : 'pixels'
  const repeatIdentical = changedPixels === null ? dataUrl === dataUrl2 : changedPixels === 0
  const emojiCanvas = renderEmoji()
  const emojiUrl = emojiCanvas.toDataURL('image/png')
  let emojiPixelHash = null
  try {
    emojiPixelHash = await sha256Hex(emojiCanvas.getContext('2d').getImageData(0, 0, emojiCanvas.width, emojiCanvas.height).data)
  } catch (e) {
    console.warn('Emoji pixel read-back failed', e)
  }

  return {
    blocked: false,
    dataUrl,
    emojiUrl,
    pixelHash,
    pngHash: await sha256Hex(dataUrl),
    emojiPixelHash,
    repeatIdentical,
    repeatBasis,
    changedPixels,
    pixelReadError,
    opaquePixels: opaque,
    blank,
    knownAnswer,
    verdict: classifyStability({ blocked: blank, repeatIdentical, knownAnswer }),
    toDataURLNative: /\[native code\]/.test(Function.prototype.toString.call(HTMLCanvasElement.prototype.toDataURL)),
    metrics: textMetrics(),
    bytes: dataUrl.length,
  }
}
