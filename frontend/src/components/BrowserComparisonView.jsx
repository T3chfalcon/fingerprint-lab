import { BROWSER_OUTCOMES, CAUSES, compareBrowsers, summariseBrowsers } from '../lib/browsers'
import { Badge, SourceTag } from './ui'

const fmtBits = (b) => b.toFixed(1)
const COMPONENT_LABEL = { canvas: 'Canvas', 'webgl.identity': 'WebGL strings', 'webgl.params': 'WebGL limits', 'webgl.image': 'WebGL drawing', audio: 'Audio', device: 'Device properties', fonts: 'Fonts', client_hints: 'Client Hints' }
const componentLabel = (k) => COMPONENT_LABEL[k] || k

function cell(s) {
  if (!s) return <span className="text-muted">not measured</span>
  if (s.status === 'restricted') {
    const why = { unsupported: 'not implemented', blocked: 'blocked', denied: 'permission denied', timeout: 'timed out', error: 'failed' }[s.kind] || 'unavailable'
    return (
      <span className="text-muted" title={s.reason || ''}>
        {why}
      </span>
    )
  }
  if (s.status === 'randomized') return <span className="text-fg-2">randomized</span>
  const v = s.withheld ? <span className="text-muted">hidden (stored as a hash)</span> : <span className="mono text-fg-2">{s.value}</span>
  return s.status === 'modified' ? (
    <span>
      {v} <span className="text-muted">(altered)</span>
    </span>
  ) : (
    v
  )
}

function Card({ title, source, children }) {
  return (
    <section className="panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-fg">{title}</h4>
        <SourceTag kind={source} />
      </div>
      <div className="mt-2 text-sm text-fg-2">{children}</div>
    </section>
  )
}

const CHECK_TONE = { same: 'text-fg-2', different: 'text-warn', unknown: 'text-muted' }

function ExposureColumn({ name, e }) {
  return (
    <div>
      <div className="label mb-1">{name}</div>
      <ul className="space-y-0.5">
        <li>
          <span className="font-mono text-fg">{e.readable}</span> of {e.total} readable
        </li>
        <li>{e.altered} altered · {e.randomized} randomized</li>
        <li>{e.blocked} blocked · {e.notImplemented} not implemented</li>
        {e.failed > 0 && <li>{e.failed} failed or timed out</li>}
        {e.unknownKind > 0 && <li className="text-muted">{e.unknownKind} unavailable for an unrecorded reason (older run)</li>}
        <li className="text-muted">
          Entropy estimate {fmtBits(e.bits[0])}–{fmtBits(e.bits[1])} bits
        </li>
      </ul>
    </div>
  )
}

export function BrowserComparisonView({ a, b, repeatA, repeatB }) {
  const cmp = compareBrowsers(a, b, { repeatA, repeatB })
  const { envA, envB, checks } = cmp.fair
  const l = cmp.linkability
  const sameDevice = checks.find((c) => c.id === 'device')
  const differences = cmp.rows.filter((r) => r.cause)
  const same = cmp.rows.filter((r) => !r.cause)
  const nameA = `A: ${envA.label}`
  const nameB = `B: ${envB.label}`

  return (
    <div className="space-y-4" data-testid="browser-comparison">
      <div className="rounded-md border border-line bg-surface-2 p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="label">Summary</span>
          <SourceTag kind="inferred" />
        </div>
        <p className="text-sm text-fg">{summariseBrowsers(cmp)}</p>
      </div>

      {(cmp.incompatible || cmp.repeatWarnings.length > 0) && (
        <div className="rounded-md border border-l-[3px] border-line border-l-crit bg-surface px-4 py-3 text-sm text-fg-2">
          {cmp.incompatible && (
            <p>
              <span className="font-semibold text-crit">Different measurement methods.</span> These runs were measured with different versions of the lab’s probes ({a.methodVersion} and {b.methodVersion}). Signals may not measure the same thing, so differences below may come from the lab, not the browsers.
            </p>
          )}
          {cmp.repeatWarnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      <section className="panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-fg">Is this a fair comparison?</h4>
          <SourceTag kind="inferred" />
        </div>
        <p className="mt-1 text-xs text-muted">Read this first. Each row that differs is a reason the results below can differ without any privacy protection being involved.</p>
        <div className="mt-3 divide-y divide-line">
          {checks.map((c) => (
            <div key={c.id} className="grid gap-x-4 gap-y-0.5 py-2 text-[13px] sm:grid-cols-[minmax(9rem,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_6rem]">
              <div className="font-medium text-fg">{c.label}</div>
              <div className="mono text-fg-2">
                <span className="font-sans text-xs text-muted sm:hidden">A: </span>
                {c.a}
              </div>
              <div className="mono text-fg-2">
                <span className="font-sans text-xs text-muted sm:hidden">B: </span>
                {c.b}
              </div>
              <div className={`sm:text-right ${CHECK_TONE[c.status]}`}>{c.status}</div>
              {c.status === 'different' && c.detail && <p className="text-xs text-muted sm:col-span-4">{c.detail}</p>}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          A: {envA.basis.join('. ')}. B: {envB.basis.join('. ')}.
        </p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="1. Exposure" source="browser">
          <div className="grid grid-cols-2 gap-3">
            <ExposureColumn name={nameA} e={cmp.exposure.a} />
            <ExposureColumn name={nameB} e={cmp.exposure.b} />
          </div>
          <p className="mt-2 text-xs text-muted">“Not implemented” means the browser does not have the API; it is not a privacy setting. Fewer readable signals is not automatically more private: what matters is whether the remaining values are common or rare, which the lab cannot measure from two runs.</p>
        </Card>

        <Card title="2. Linkability" source="inferred">
          {l.status === 'unknown' ? (
            <p>{l.reason}</p>
          ) : (
            <>
              <p className="font-mono text-xl font-semibold text-fg">
                {l.matching.length} <span className="font-sans text-sm font-normal text-muted">of {l.matching.length + l.differing.length} shared fingerprint parts identical</span>
              </p>
              <p className="mt-1 text-xs text-muted">
                {l.matching.length > 0 && <>Same: {l.matching.map(componentLabel).join(', ')}. </>}
                {l.differing.length > 0 && <>Different: {l.differing.map(componentLabel).join(', ')}. </>}
                {l.onlyBefore.length + l.onlyAfter.length > 0 && <>In one run only: {[...l.onlyBefore, ...l.onlyAfter].map(componentLabel).join(', ')}.</>}
              </p>
              <p className="mt-2">
                {sameDevice.status === 'same' && l.matching.length === 0
                  ? 'Both runs are labelled as the same device, and no measured part matches: these signals alone would not connect the two browsers. Other signals, such as the IP address, might.'
                  : sameDevice.status === 'same'
                  ? 'Both runs are labelled as the same device. Identical parts are signals a tracker could use to connect these two browsers on this device.'
                  : sameDevice.status === 'different'
                    ? 'The runs are labelled as different devices. Identical parts here mean both devices share common values, not that the runs are connected.'
                    : 'No device names were recorded, so the lab cannot tell whether identical parts connect one device or are values shared by many devices.'}
              </p>
            </>
          )}
        </Card>

        <Card title="3. Detectability" source="browser">
          <div className="grid grid-cols-2 gap-3">
            {[
              [nameA, cmp.detectable.a],
              [nameB, cmp.detectable.b],
            ].map(([n, list]) => (
              <div key={n}>
                <div className="label mb-1">{n}</div>
                <p>{list.length ? list.join(', ') : 'No protection detected in these signals.'}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Protections a page can observe: randomized, altered or blocked signals, as detected by this lab. A visible protection is itself information; whether it makes a browser rarer depends on how many people use it.</p>
        </Card>

        <Card title="4. Consistency" source="inferred">
          <ul className="space-y-1">
            {Object.entries(cmp.causeCounts).map(([k, n]) => (
              <li key={k}>
                <span className="font-mono text-fg">{n}</span> {CAUSES[k].label.toLowerCase()}
                <span className="block text-xs text-muted">{CAUSES[k].detail}</span>
              </li>
            ))}
            {!Object.keys(cmp.causeCounts).length && <li>No differences.</li>}
          </ul>
          {!cmp.repeats.a && !cmp.repeats.b && <p className="mt-2 text-xs text-warn">No repeat runs selected. Without them, the lab cannot tell which differences also occur within one browser from run to run.</p>}
        </Card>
      </div>

      <section className="panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-fg">Signal by signal</h4>
          <SourceTag kind="browser" />
          <span className="text-xs text-muted">values as measured in each run; the likely cause is inferred</span>
        </div>
        <div className="mt-3 divide-y divide-line">
          {[...differences, ...same].map((r) => (
            <div key={r.id} className="grid gap-x-4 gap-y-1 py-2 text-[13px] sm:grid-cols-[minmax(9rem,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_11rem]">
              <div className="font-medium text-fg">{r.label}</div>
              <div>
                <span className="text-xs text-muted sm:hidden">A: </span>
                {cell(r.a)}
              </div>
              <div>
                <span className="text-xs text-muted sm:hidden">B: </span>
                {cell(r.b)}
              </div>
              <div className="sm:text-right">
                <Badge tone={BROWSER_OUTCOMES[r.outcome].tone}>
                  {BROWSER_OUTCOMES[r.outcome].label}
                  {r.side ? ` (${r.side})` : ''}
                </Badge>
                {r.cause && <span className="mt-0.5 block text-[11px] text-muted">{CAUSES[r.cause].label}</span>}
                {r.noisy && r.cause !== 'noise' && <span className="block text-[11px] text-warn">also varied between repeat runs</span>}
                {r.kindUnknown && <span className="block text-[11px] text-muted">reason not recorded (older run)</span>}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
