import { useState } from 'react'
import { href } from '../router'
import { WORLD_POPULATION_BITS } from '../lib/entropy'
import { GROUPS } from '../lib/priors'
import { Badge, SourceTag } from './ui'

const fmtBits = (b) => b.toFixed(1)
/** Estimates get two significant figures: "240,000", not "239,555". */
const fmtOneIn = (n) => {
  const r = Number(n.toPrecision(2))
  return r >= 1e9 ? `${r / 1e9} billion` : r >= 1e6 ? `${r / 1e6} million` : r.toLocaleString()
}

const REID_TONE = { recognised: 'text-crit', partial: 'text-warn', 'not-recognised': 'text-ok', 'not-run': 'text-muted' }
const STATUS_TONE = { exposed: 'warn', modified: 'accent', randomized: 'ok', restricted: 'ok' }
const STATUS_LABEL = { exposed: 'exposed', modified: 'modified', randomized: 'randomized', restricted: 'restricted' }

/** Compact summary shown under the top navigation on every page. */
export function ExposureBar({ scores, hasSignals }) {
  const c = scores.complexity
  const items = [
    ['Exposure (est.)', hasSignals ? `${Math.round(scores.exposure.low)}–${Math.round(scores.exposure.high)}% ${scores.exposure.level}` : '—', null, 'Identity exposure: share of the information needed to single out one person, estimated'],
    ['Entropy (est.)', hasSignals ? `${fmtBits(scores.uniqueness.conservativeBits)}–${fmtBits(scores.uniqueness.upperBits)} bits` : '—', null, 'Estimated fingerprint entropy, lower and upper estimate'],
    ['Re-identification', scores.reidentification.label, REID_TONE[scores.reidentification.status], 'Result of the opt-in re-identification experiment'],
    ['Signals', hasSignals ? `${c.exposed + c.modified} of ${c.total}` : '—', null, 'Signals collected with a value'],
    ['Restricted / randomized', hasSignals ? `${c.restricted + c.randomized}` : '—', null, 'Signals the browser restricted or randomized'],
  ]
  return (
    <a href={href('/experiments')} className="block border-t border-line hover:bg-surface-2" aria-label="Score summary. Open the experiments overview for details.">
      <div className="mx-auto flex max-w-[1280px] flex-wrap gap-x-5 gap-y-0.5 px-4 py-1.5 text-xs sm:px-6">
        {items.map(([label, value, tone, title]) => (
          <span key={label} className="flex shrink-0 items-baseline gap-1.5" title={title}>
            <span className="text-muted">{label}</span>
            <span className={`font-mono font-medium ${tone || 'text-fg'}`}>{value}</span>
          </span>
        ))}
      </div>
    </a>
  )
}

function Measure({ number, title, question, source, children }) {
  return (
    <section className="panel flex flex-col p-4">
      <div className="label">Measure {number}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold text-fg">{title}</h3>
        <SourceTag kind={source} />
      </div>
      <p className="mt-0.5 text-sm text-muted">{question}</p>
      <div className="mt-3 flex-1 text-sm text-fg-2">{children}</div>
    </section>
  )
}

function SignalTable({ signals }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-[13px]">
        <thead className="text-muted">
          <tr className="border-b border-line">
            <th className="py-1.5 pr-3 font-medium">Signal</th>
            <th className="py-1.5 pr-3 font-medium">Status</th>
            <th className="py-1.5 pr-3 font-medium">Correlation group</th>
            <th className="py-1.5 pr-3 font-medium">Published value</th>
            <th className="py-1.5 font-medium">Source of the value</th>
          </tr>
        </thead>
        <tbody>
          {signals.map((s) => (
            <tr key={s.id} className="border-b border-line align-top">
              <td className="py-1.5 pr-3 text-fg">
                {s.label}
                <span className="block font-mono text-[11.5px] [overflow-wrap:anywhere] text-muted">{s.status === 'restricted' ? s.reason : s.value}</span>
              </td>
              <td className="py-1.5 pr-3">
                <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
              </td>
              <td className="py-1.5 pr-3 text-fg-2">{GROUPS[s.group]?.label || s.group}</td>
              <td className="py-1.5 pr-3 font-mono text-fg-2">{s.prior ? `${s.prior.bits} bits${s.prior.match === 'related' ? ' (related)' : ''}` : 'not quantified'}</td>
              <td className="py-1.5 text-xs text-muted">{s.prior ? s.prior.source : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The four measures, kept separate, with the evidence behind each. */
export function ScoresPanel({ scores, signals }) {
  const [showTable, setShowTable] = useState(false)
  const { complexity: c, stability: st, uniqueness: u, exposure: e, reidentification: r } = scores

  if (!signals.length) {
    return (
      <section className="panel p-5">
        <h2 className="text-base font-semibold text-fg">How identifiable is this browser?</h2>
        <p className="mt-2 text-sm text-muted">Run at least one experiment to see the four measures.</p>
      </section>
    )
  }

  return (
    <section className="space-y-4" aria-labelledby="scores-title">
      <div className="max-w-[68ch]">
        <h2 id="scores-title" className="text-base font-semibold text-fg">
          How identifiable is this browser?
        </h2>
        <p className="mt-1 text-sm text-fg-2">
          Four separate questions, answered separately. They are not added together. See{' '}
          <a className="text-accent underline" href={href('/methodology')}>
            Methodology
          </a>{' '}
          for how each is calculated.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Measure number={1} title="Complexity" question="How much does this browser expose?" source="browser">
          <p className="font-mono text-2xl font-semibold text-fg">
            {c.exposed + c.modified} <span className="font-sans text-sm font-normal text-muted">of {c.total} signals collected</span>
          </p>
          <ul className="mt-2 space-y-0.5">
            <li>{c.exposed} exposed with a real value</li>
            <li>{c.modified} read but modified by the browser</li>
            <li>{c.randomized} randomized on every read</li>
            <li>{c.restricted} restricted or unavailable</li>
          </ul>
          <p className="mt-2 text-xs text-muted">Restricting a signal reduces exposure, but a browser that restricts unusual things can stand out for that reason.</p>
        </Measure>

        <Measure number={2} title="Stability" question="Will these values be the same next time?" source="inferred">
          {st.measured ? (
            <>
              <p className="font-mono text-2xl font-semibold text-fg">
                {st.stable} <span className="font-sans text-sm font-normal text-muted">of {st.measured} rendering outputs unmodified and stable</span>
              </p>
              <ul className="mt-2 space-y-0.5">
                {st.surfaces.map((s) => (
                  <li key={s.id}>
                    {s.label}: <span className="text-fg">{{ exposed: 'stable, unmodified', modified: 'modified, stable within this session', randomized: 'randomized on every read', restricted: 'blocked or unavailable' }[s.status] || s.status}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted">Run the Canvas, WebGL and Audio experiment.</p>
          )}
          <p className="mt-2 text-xs text-muted">
            {st.crossSession
              ? `Between your stored check and this one: ${st.crossSession.unchanged.length} signal(s) unchanged, ${st.crossSession.changed.length} changed (server-observed).`
              : 'Within-session tests cannot show whether values change in a new session. The re-identification experiment below measures that directly.'}
          </p>
        </Measure>

        <Measure number={3} title="Estimated population uniqueness" question="How rare are values like these?" source="inferred">
          <p className="font-mono text-2xl font-semibold text-fg">
            {fmtBits(u.conservativeBits)}–{fmtBits(u.upperBits)} <span className="font-sans text-sm font-normal text-muted">bits (estimate)</span>
          </p>
          <p className="mt-1">
            On average, values like these would be shared by about 1 in {fmtOneIn(u.oneInConservative)} to 1 in {fmtOneIn(u.oneInUpper)} browsers. {WORLD_POPULATION_BITS.toFixed(1)} bits would single out one person on Earth.
          </p>
          <p className="mt-2 text-xs text-muted">
            Based on published 2010 population averages for {u.upperParts.length} signal(s). {u.notQuantified.length} exposed signal(s), including{' '}
            {u.notQuantified.slice(0, 3).join(', ')}
            {u.notQuantified.length > 3 ? '…' : ''}, have no verified published value and are not counted, so the real figure is likely higher. These are averages for the signal types, not a measurement of how rare your particular values are.
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold text-fg">Identity exposure:</span> {Math.round(e.low)}–{Math.round(e.high)}% of the information needed to single out one person ({e.level}, based on the lower figure).
          </p>
        </Measure>

        <Measure number={4} title="Re-identification evidence" question="Was this browser actually recognised?" source="server">
          <p className={`font-mono text-2xl font-semibold ${REID_TONE[r.status]}`}>{r.label}</p>
          <p className="mt-2">
            {r.status === 'not-run'
              ? 'No evidence yet. This is the only measure based on an actual recognition attempt. Run the opt-in experiment below.'
              : r.status === 'recognised'
                ? 'The lab’s server recognised this exact fingerprint from an earlier check, with no cookie.'
                : r.status === 'partial'
                  ? 'The exact fingerprint changed, but a stored fingerprint shares some signals. A tracker would try to link them.'
                  : 'No stored fingerprint shares a signal with this one.'}
          </p>
          <p className="mt-2 text-xs text-muted">Evidence about this server only.</p>
        </Measure>
      </div>

      <div>
        <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
          {showTable ? 'Hide' : 'Show'} all {signals.length} signals and how each is counted
        </button>
        {showTable && (
          <div className="panel mt-2 p-4">
            <SignalTable signals={signals} />
            {u.droppedByGrouping.length > 0 && <p className="mt-3 text-xs text-muted">Left out of the lower estimate because a stronger signal in the same group already counts: {u.droppedByGrouping.join(', ')}.</p>}
          </div>
        )}
      </div>
    </section>
  )
}
