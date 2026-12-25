// Candidate fonts spanning Windows, macOS, Linux, Android and common app bundles
// (Office, Adobe, LibreOffice). Presence reveals OS, locale packs and software.
export const FONT_CANDIDATES = [
  // Windows
  'Segoe UI', 'Segoe UI Emoji', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel',
  'Tahoma', 'Trebuchet MS', 'Verdana', 'Georgia', 'Lucida Console', 'MS Gothic', 'Malgun Gothic',
  'Microsoft YaHei', 'Yu Gothic', 'Ebrima', 'Gadugi', 'Nirmala UI', 'Bahnschrift', 'Cascadia Code',
  // macOS / iOS
  'Helvetica Neue', 'Menlo', 'Monaco', 'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Optima',
  'Hoefler Text', 'Didot', 'American Typewriter', 'Apple Chancery', 'Geneva', 'PingFang SC',
  'Hiragino Sans', 'SF Pro Text', 'Apple Color Emoji',
  // Linux
  'DejaVu Sans', 'DejaVu Serif', 'Liberation Sans', 'Liberation Mono', 'Ubuntu', 'Ubuntu Mono',
  'Cantarell', 'Noto Sans', 'Noto Color Emoji', 'Noto Sans CJK SC', 'Droid Sans', 'FreeSans',
  'Nimbus Sans', 'Fira Sans', 'Fira Code', 'Source Code Pro', 'Hack', 'Inter',
  // Android / Chrome OS
  'Roboto', 'Roboto Mono', 'Product Sans',
  // Office / Adobe / misc apps
  'Aptos', 'Arial Narrow', 'Book Antiqua', 'Bookman Old Style', 'Century Gothic', 'Franklin Gothic Medium',
  'Garamond', 'Gill Sans MT', 'Lucida Sans Unicode', 'Palatino Linotype', 'Rockwell', 'Wingdings',
  'Minion Pro', 'Myriad Pro', 'Adobe Caslon Pro', 'Open Sans', 'Lato', 'Comic Sans MS', 'Impact',
]

const BASES = ['monospace', 'sans-serif', 'serif']
const SAMPLE = 'mmmmmmmmmmlli1|WQ@#%&ÆŒ'

/** Detect installed fonts by comparing glyph metrics against generic fallbacks. */
export function detectFonts(candidates = FONT_CANDIDATES) {
  const ctx = document.createElement('canvas').getContext('2d')
  const measure = (font) => {
    ctx.font = font
    const m = ctx.measureText(SAMPLE)
    return `${m.width.toFixed(3)}:${(m.actualBoundingBoxAscent ?? 0).toFixed(3)}:${(m.actualBoundingBoxDescent ?? 0).toFixed(3)}`
  }
  const baseline = Object.fromEntries(BASES.map((b) => [b, measure(`72px ${b}`)]))
  const t0 = performance.now()
  const detected = candidates.filter((name) =>
    BASES.some((base) => measure(`72px "${name}", ${base}`) !== baseline[base]),
  )
  return { detected, tested: candidates.length, ms: performance.now() - t0 }
}
