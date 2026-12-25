import { useState } from 'react'
import { ModuleCard } from '../components/ModuleCard'
import { Badge, HashLine, KVTable, Section, SourceTag } from '../components/ui'
import { BREAKDOWNS } from '../content/breakdowns'
import { VERDICTS } from '../lib/stability'

function Waveform({ samples }) {
  if (!samples?.length) return null
  const max = Math.max(...samples.map(Math.abs), 1e-9)
  const w = 300
  const h = 56
  const pts = samples.map((v, i) => `${(i / (samples.length - 1)) * w},${h / 2 - (v / max) * (h / 2 - 2)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-14 w-full text-accent" preserveAspectRatio="none" role="img" aria-label="Compressor output samples">
      <line x1="0" x2={w} y1={h / 2} y2={h / 2} className="stroke-line-strong" strokeWidth="0.5" />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

const VERDICT_TONE = { blocked: 'ok', 'per-draw': 'ok', 'session-stable': 'ok', unmodified: 'warn', unverified: 'warn' }

/** The randomization verdict for one surface, with the evidence from both tests. */
function StabilityPanel({ surface }) {
  if (!surface?.verdict) return null
  const v = VERDICTS[surface.verdict]
  const k = surface.knownAnswer
  return (
    <div className="rounded-md border border-line bg-surface-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-fg">Randomization check</span>
        <Badge tone={VERDICT_TONE[surface.verdict]}>{v.label}</Badge>
        <SourceTag kind="inferred" />
      </div>
      <KVTable
        className="mt-2"
        rows={[
          ['Repeat test', surface.repeatIdentical === undefined ? 'not run' : surface.repeatIdentical ? 'two draws identical' : `two draws differed${surface.changedPixels ? ` (${surface.changedPixels} pixels)` : ''}`],
          ['Known-answer test', k?.ok === true ? `exact (${k.total} values)` : k?.ok === false ? `${k.mismatched} of ${k.total} values altered` : k?.error ? `not available: ${k.error}` : 'not run'],
        ]}
      />
      <p className="mt-2 text-xs leading-relaxed text-fg-2">{v.summary}</p>
    </div>
  )
}

function Failure({ part }) {
  return <p className="text-sm text-fg-2">{part?.error || part?.reason || 'Not measured.'}</p>
}

export function RenderingModule({ state, onRun, flags }) {
  const [showExt, setShowExt] = useState(false)
  const d = state?.data
  const c = d?.canvas
  const g = d?.webgl
  const a = d?.audio
  const ctx = a?.context

  return (
    <ModuleCard id="rendering" state={state} onRun={onRun} flags={flags} breakdown={BREAKDOWNS.rendering}>
      {d && (
        <>
          <Section title="Canvas 2D" source="browser">
            {c?.error || c?.blocked ? (
              <Failure part={c} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="min-w-0 space-y-3">
                  <div className="overflow-hidden rounded-md border border-line bg-white p-2">
                    <img src={c.dataUrl} alt="The canvas drawing used for the fingerprint" className="w-full" />
                  </div>
                  <div className="overflow-hidden rounded-md border border-line bg-white p-2">
                    <img src={c.emojiUrl} alt="The emoji drawing used for the fingerprint" className="h-8 max-w-full object-contain object-left" />
                  </div>
                  <StabilityPanel surface={c} />
                </div>
                <div className="min-w-0 space-y-3">
                  <HashLine label="SHA-256 of the drawing’s pixels" hash={c.pixelHash} note={c.pixelHash ? 'used as the canvas fingerprint' : `pixels unreadable: ${c.pixelReadError}`} />
                  <HashLine label="SHA-256 of the emoji drawing’s pixels" hash={c.emojiPixelHash} />
                  <HashLine label="SHA-256 of the PNG file (toDataURL)" hash={c.pngHash} note="Shown for comparison only. PNG files can carry encoder metadata that is not part of the drawing, so this hash can change while the pixels do not." />
                  {c.pixelReadError && <p className="text-xs text-muted">Pixel comparison unavailable: {c.pixelReadError}</p>}
                  <KVTable rows={Object.entries(c.metrics).map(([k, m]) => [`text width (${k})`, `${m.width} px · ascent ${m.ascent} · descent ${m.descent}`])} />
                </div>
              </div>
            )}
          </Section>

          <Section title="WebGL" source="browser" right={g?.supported && <Badge tone={g.debugRendererInfo ? 'crit' : 'ok'}>{g.debugRendererInfo ? 'GPU model exposed' : 'GPU model hidden'}</Badge>}>
            {g?.error || !g?.supported ? (
              <Failure part={g} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <KVTable
                  rows={[
                    ['Unmasked vendor', g.identity.unmaskedVendor],
                    ['Unmasked renderer', g.identity.unmaskedRenderer],
                    ['Vendor', g.identity.vendor],
                    ['Renderer', g.identity.renderer],
                    ['Version', g.identity.version],
                    ['Shading language', g.identity.shadingLanguage],
                    ['Max texture size', g.params.maxTextureSize],
                    ['Max viewport', g.params.maxViewportDims],
                    ['Fragment highp float', g.params.fragmentHighFloat],
                    ['WebGL 2 available', g.webgl2],
                  ]}
                />
                <div className="min-w-0 space-y-3">
                  <HashLine label="SHA-256 of identity strings" hash={g.identityHash} note="measured values only" />
                  <HashLine label="SHA-256 of limits and extensions" hash={g.paramsHash} />
                  {g.image?.error ? <p className="text-sm text-fg-2">WebGL drawing failed: {g.image.error}</p> : <HashLine label="SHA-256 of the WebGL drawing" hash={g.image.hash} />}
                  <StabilityPanel surface={g.image} />
                  <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setShowExt((s) => !s)} aria-expanded={showExt}>
                    {showExt ? 'Hide' : 'Show'} {g.extensions.length} extensions
                  </button>
                  {showExt && <div className="mono text-[11.5px] leading-relaxed text-fg-2">{g.extensions.join(' · ')}</div>}
                </div>
              </div>
            )}
          </Section>

          <Section title="Audio (offline processing)" source="browser">
            {a?.error || !a?.supported ? (
              <Failure part={a} />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="min-w-0 space-y-3">
                  <Waveform samples={a.preview} />
                  <StabilityPanel surface={a} />
                </div>
                <div className="min-w-0 space-y-3">
                  <KVTable
                    rows={[
                      ['Sum of |samples| 4500–5000', a.sum.toFixed(14)],
                      ['Sample rate', ctx?.unavailable ? ctx : ctx.sampleRate],
                      ['Max channels', ctx?.unavailable ? ctx : ctx.maxChannelCount],
                      ['Base latency', ctx?.unavailable ? ctx : ctx.baseLatency],
                    ]}
                  />
                  <HashLine label="SHA-256 of the samples" hash={a.hash} />
                </div>
              </div>
            )}
          </Section>
        </>
      )}
    </ModuleCard>
  )
}
