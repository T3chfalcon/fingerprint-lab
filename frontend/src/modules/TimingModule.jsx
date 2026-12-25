import { ModuleCard } from '../components/ModuleCard'
import { Badge, KVTable, Section, SourceTag, Stat } from '../components/ui'
import { BREAKDOWNS } from '../content/breakdowns'
import { fmtMs } from '../lib/format'
import { describeAccuracy } from './definitions'

function DeltaChart({ calibration, threshold }) {
  const max = Math.max(...calibration.flatMap((c) => [c.cold.ms, c.warm.ms]), threshold) || 1
  const pct = (v) => `${Math.max(0.8, (v / max) * 100)}%`
  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        {calibration.map((c, i) => (
          <div key={c.token} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-2">
            <span className="font-mono text-[11px] text-muted">#{i + 1}</span>
            <div className="relative space-y-0.5">
              <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-crit" style={{ left: `${(threshold / max) * 85}%` }} aria-hidden />
              <div className="flex items-center gap-2">
                <div className="h-2.5 shrink-0 rounded-sm bg-fg-2" style={{ width: `calc(${pct(c.cold.ms)} * 0.85)` }} />
                <span className="relative bg-surface px-0.5 font-mono text-[10.5px] whitespace-nowrap text-fg-2">{fmtMs(c.cold.ms)}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2.5 shrink-0 rounded-sm bg-accent" style={{ width: `calc(${pct(c.warm.ms)} * 0.85)` }} />
                <span className="relative bg-surface px-0.5 font-mono text-[10.5px] whitespace-nowrap text-fg-2">{fmtMs(c.warm.ms)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-fg-2" /> uncached (downloaded)</span>
        <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-accent" /> cached</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 border-l border-dashed border-crit" /> decision threshold {fmtMs(threshold)}</span>
      </div>
    </div>
  )
}

function Histogram({ buckets }) {
  const max = Math.max(...buckets.map((b) => b.count), 1)
  return (
    <div>
      <div className="flex h-20 items-end gap-0.5">
        {buckets.map((b, i) => (
          <div key={i} className="flex-1 rounded-t-sm bg-line-strong" style={{ height: `${(b.count / max) * 100}%` }} title={`${fmtMs(b.from, 4)}: ${b.count}`} />
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
        <span>{fmtMs(buckets[0]?.from, 4)}</span>
        <span>{fmtMs(buckets[buckets.length - 1]?.from, 4)}</span>
      </div>
    </div>
  )
}

/** A 0–100% scale showing the estimate, its 95% interval, and the 50% chance line. */
function IntervalBar({ score }) {
  const { low, high } = score.ci
  return (
    <div className="mt-2" role="img" aria-label={`Accuracy ${Math.round(score.accuracy * 100)}%, 95% interval ${Math.round(low * 100)} to ${Math.round(high * 100)}%`}>
      <div className="relative h-5">
        <div className="absolute inset-x-0 top-2 h-1 rounded bg-surface-2" />
        <div className="absolute top-2 h-1 rounded bg-accent/40" style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />
        <div className="absolute top-0.5 h-4 w-0.5 bg-accent" style={{ left: `${score.accuracy * 100}%` }} />
        <div className="absolute top-0 h-5 border-l border-dashed border-muted" style={{ left: '50%' }} />
      </div>
      <div className="flex justify-between font-mono text-[10px] text-muted">
        <span>0%</span>
        <span>50% = guessing</span>
        <span>100%</span>
      </div>
    </div>
  )
}

function ScoreLine({ label, score, source }) {
  return (
    <div className="panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg">{label}</span>
        <SourceTag kind={source} />
      </div>
      {score.n ? (
        <>
          <p className="mt-1 text-sm text-fg-2">{describeAccuracy(score)}</p>
          <IntervalBar score={score} />
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">Not observable in this browser.</p>
      )}
    </div>
  )
}

const pctInt = (x) => `${Math.round(x * 100)}%`

export function TimingModule({ state, onRun, flags }) {
  const d = state?.data
  const ts = d?.cache.timingScore
  return (
    <ModuleCard id="timing" state={state} onRun={onRun} flags={flags} breakdown={BREAKDOWNS.timing}>
      {d && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Clock step (smallest)" value={d.timer.error ? '—' : fmtMs(d.timer.minStepMs, 4)} sub={d.timer.error ? 'unavailable' : `${d.timer.samples} samples · ${d.timer.jitterDetected ? 'jitter detected' : 'no jitter detected'}`} />
            <Stat label="Uncached median" value={fmtMs(d.cache.stats.cold.median)} sub={`n = ${d.cache.stats.cold.n} · middle half ${fmtMs(d.cache.stats.cold.q1)}–${fmtMs(d.cache.stats.cold.q3)}`} />
            <Stat label="Cached median" value={fmtMs(d.cache.stats.warm.median)} sub={`n = ${d.cache.stats.warm.n} · middle half ${fmtMs(d.cache.stats.warm.q1)}–${fmtMs(d.cache.stats.warm.q3)}`} />
            <Stat label="Blind test accuracy" value={ts.n ? pctInt(ts.accuracy) : '—'} sub={ts.n ? `n = ${ts.n} · 95% interval ${pctInt(ts.ci.low)}–${pctInt(ts.ci.high)}` : 'no scored guesses'} />
          </div>

          <Section title="How to read the blind test" source="inferred">
            <div className="prose-lab text-sm">
              <p>Half of the {ts.n} test files were secretly loaded first. The lab then guessed which ones from timing alone, using the threshold learned during calibration. Pure guessing scores about 50%.</p>
              <p>
                The shaded band is the 95% confidence interval: the range of true accuracies that fit this run’s results. If the band crosses the 50% line, this run cannot tell the attack apart from guessing — in either direction. Small samples give wide bands; run again to see how much the result varies.
              </p>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <ScoreLine label="Guess from timing" score={ts} source="inferred" />
              <ScoreLine label="Read from transferSize" score={d.cache.oracleScore} source="browser" />
            </div>
          </Section>

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Section title={`Calibration — ${d.cache.calibration.length} pairs, ${d.cache.kb} KB file`} source="browser">
              <DeltaChart calibration={d.cache.calibration} threshold={d.cache.stats.threshold} />
              <p className="mt-3 text-xs text-muted">One warm-up request ({fmtMs(d.cache.warmup.ms)}) was made first and is not counted, so connection setup does not inflate the first uncached time.</p>
            </Section>
            <div className="min-w-0 space-y-4">
              <Section title="performance.now() step distribution" source="browser" right={!d.timer.error && <Badge>{d.timer.samples} samples</Badge>}>
                {d.timer.error ? (
                  <p className="text-sm text-muted">{d.timer.error}</p>
                ) : (
                  <>
                    <Histogram buckets={d.timer.histogram} />
                    <KVTable
                      className="mt-3"
                      rows={[
                        ['median step', fmtMs(d.timer.medianStepMs, 4)],
                        ['distinct steps', d.timer.distinctSteps],
                        ['crossOriginIsolated', d.timer.crossOriginIsolated],
                      ]}
                    />
                  </>
                )}
              </Section>
              <Section title="First uncached request, by phase" source="browser">
                {d.cache.calibration[0]?.cold.phases ? (
                  <KVTable
                    rows={Object.entries({ 'DNS lookup': 'dns', 'TCP connect': 'connect', TLS: 'tls', 'time to first byte': 'ttfb', download: 'download' }).map(([label, key]) => {
                      const v = d.cache.calibration[0].cold.phases[key]
                      return [label, v === null ? 'not reported (connection reused, plain HTTP, or hidden)' : fmtMs(v, 3)]
                    })}
                  />
                ) : (
                  <p className="text-sm text-muted">Resource Timing entries were not available in this browser.</p>
                )}
              </Section>
            </div>
          </div>

          <Section title="Blind test — hidden truth vs. guesses" source="inferred">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-[12.5px]">
                <thead className="text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1.5 pr-3 font-medium">file</th>
                    <th className="py-1.5 pr-3 font-medium">time</th>
                    <th className="py-1.5 pr-3 font-medium">loaded before?</th>
                    <th className="py-1.5 pr-3 font-medium">timing guess</th>
                    <th className="py-1.5 pr-3 font-medium">transferSize</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {d.cache.attack.map((a) => (
                    <tr key={a.token} className="border-b border-line">
                      <td className="py-1.5 pr-3 text-fg-2">{a.token.slice(0, 8)}</td>
                      <td className="py-1.5 pr-3">{fmtMs(a.ms)}</td>
                      <td className="py-1.5 pr-3">{a.visited ? 'yes' : 'no'}</td>
                      <td className="py-1.5 pr-3">
                        <Badge tone={a.guess === a.visited ? 'ok' : 'crit'}>{a.guess ? 'cached' : 'downloaded'}</Badge>
                      </td>
                      <td className="py-1.5 pr-3">{a.oracle == null ? 'not observable' : a.oracle ? 'cached' : 'downloaded'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">Testing a file loads it, so each file can be tested only once — a real attacker also gets one guess per resource.</p>
          </Section>
        </>
      )}
    </ModuleCard>
  )
}
