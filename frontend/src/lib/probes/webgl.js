import { fromError, isUnavailable, unavailable } from '../availability'
import { sha256Hex, stableStringify } from '../crypto'
import { classifyStability, compareRgba } from '../stability'

const VS = `
attribute vec2 p;
varying vec2 v;
void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }`

const FS = `
precision mediump float;
varying vec2 v;
void main() {
  float n = fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(sin(v.x * 9.0) * 0.5 + 0.5, cos(v.y * 7.0) * 0.5 + 0.5, n, 1.0);
}`

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed')
  return s
}

function renderImage(gl) {
  const prog = gl.createProgram()
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS))
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed')
  gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  // Two overlapping triangles with non-axis-aligned edges -> anti-aliasing differences.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.8, 0.85, -0.6, -0.2, 0.9, -0.6, 0.7, 0.9, 0.2, 0.1, -0.95]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'p')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  gl.clearColor(0.05, 0.07, 0.1, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLES, 0, 6)
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
  gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  return pixels
}

// Known answer: clearing to a colour whose channels are exact multiples of
// 1/255 must read back as those exact bytes. 0.2, 0.4 and 0.6 map to 51, 102, 153.
export function webglKnownAnswer(gl) {
  const w = gl.drawingBufferWidth
  const h = gl.drawingBufferHeight
  const results = []
  for (const [rgb, bytes] of [
    [[1, 0, 0], [255, 0, 0, 255]],
    [[0.2, 0.4, 0.6], [51, 102, 153, 255]],
  ]) {
    gl.disable(gl.SCISSOR_TEST)
    gl.clearColor(rgb[0], rgb[1], rgb[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    results.push(compareRgba(px, () => bytes, w * h))
  }
  return {
    ok: results.every((r) => r.ok),
    mismatched: results.reduce((a, r) => a + r.mismatched, 0),
    total: results.reduce((a, r) => a + r.total, 0),
    maxDelta: Math.max(...results.map((r) => r.maxDelta)),
  }
}

function arr(v) {
  return v && typeof v === 'object' && 'length' in v ? Array.from(v) : v
}

export async function probeWebGL() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 64
  let gl = null
  try {
    gl = canvas.getContext('webgl', { preserveDrawingBuffer: true }) || canvas.getContext('experimental-webgl')
  } catch (e) {
    return { supported: false, reason: fromError(e, 'WebGL context').reason }
  }
  let webgl2 = false
  try {
    webgl2 = !!document.createElement('canvas').getContext('webgl2')
  } catch {
    webgl2 = false // creation threw: treated as "not available", which is what it means here
  }
  if (!gl) {
    return { supported: false, webgl2, reason: 'getContext("webgl") returned null: WebGL is disabled (browser setting, policy or blocklisted GPU driver) or unsupported' }
  }

  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const p = (k) => arr(gl.getParameter(k))
  const precision = (shader, kind) => {
    const f = gl.getShaderPrecisionFormat(shader, kind)
    return f ? [f.rangeMin, f.rangeMax, f.precision] : unavailable('precision format not reported')
  }
  const unmasked = (key) => {
    if (!dbg) return unavailable('WEBGL_debug_renderer_info is not offered by this browser (hidden by Firefox resistFingerprinting, Safari, Tor Browser and others)', 'blocked')
    const v = gl.getParameter(dbg[key])
    return v ? v : unavailable('the browser returned an empty value', 'blocked')
  }

  const identity = {
    vendor: p(gl.VENDOR),
    renderer: p(gl.RENDERER),
    unmaskedVendor: unmasked('UNMASKED_VENDOR_WEBGL'),
    unmaskedRenderer: unmasked('UNMASKED_RENDERER_WEBGL'),
    version: p(gl.VERSION),
    shadingLanguage: p(gl.SHADING_LANGUAGE_VERSION),
  }
  const params = {
    maxTextureSize: p(gl.MAX_TEXTURE_SIZE),
    maxCubeMapTextureSize: p(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
    maxRenderbufferSize: p(gl.MAX_RENDERBUFFER_SIZE),
    maxViewportDims: p(gl.MAX_VIEWPORT_DIMS),
    maxVertexAttribs: p(gl.MAX_VERTEX_ATTRIBS),
    maxVertexUniformVectors: p(gl.MAX_VERTEX_UNIFORM_VECTORS),
    maxFragmentUniformVectors: p(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    maxVaryingVectors: p(gl.MAX_VARYING_VECTORS),
    maxCombinedTextureImageUnits: p(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
    maxTextureImageUnits: p(gl.MAX_TEXTURE_IMAGE_UNITS),
    aliasedLineWidthRange: p(gl.ALIASED_LINE_WIDTH_RANGE),
    aliasedPointSizeRange: p(gl.ALIASED_POINT_SIZE_RANGE),
    antialias: gl.getContextAttributes()?.antialias ?? unavailable('context attributes not reported'),
    vertexHighFloat: precision(gl.VERTEX_SHADER, gl.HIGH_FLOAT),
    fragmentHighFloat: precision(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT),
    fragmentMediumFloat: precision(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT),
  }
  const extensions = (gl.getSupportedExtensions() || []).slice().sort()

  let image = { hash: null, verdict: null, error: null }
  try {
    const a = await sha256Hex(renderImage(gl))
    const b = await sha256Hex(renderImage(gl))
    let knownAnswer
    try {
      knownAnswer = webglKnownAnswer(gl)
    } catch (e) {
      knownAnswer = { ok: null, error: fromError(e, 'Known-answer test').reason }
    }
    image = { hash: a, repeatIdentical: a === b, knownAnswer, verdict: classifyStability({ repeatIdentical: a === b, knownAnswer }) }
  } catch (e) {
    image.error = fromError(e, 'WebGL drawing').reason
  }

  const identityMeasured = Object.fromEntries(Object.entries(identity).filter(([, v]) => !isUnavailable(v)))
  const result = {
    supported: true,
    webgl2,
    debugRendererInfo: !!dbg,
    identity,
    params,
    extensions,
    identityHash: await sha256Hex(stableStringify(identityMeasured)),
    paramsHash: await sha256Hex(stableStringify({ params, extensions })),
    image,
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return result
}
