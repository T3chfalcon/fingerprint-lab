import { PRIORS } from '../lib/priors'
import { OUTCOMES, compareRuns, summarise } from '../lib/defence'
import { Badge, SourceTag } from './ui'

const fmtBits = (b) => b.toFixed(1)

function cell(s) {
  if (!s) return <span className="text-muted">not measured</span>
  if (s.status === 'restricted') return <span className="text-muted">blocked: {s.reason || 'unavailable'}</span>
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

const LINK_TEXT = {
  linked: ['Linked', 'text-crit', 'The stable-signal fingerprint is identical. A tracker using these signals would recognise the “after” browser as the “before” browser.'],
  partial: ['Partly linkable', 'text-warn', 'The fingerprint changed, but some parts are identical. A tracker that looks for the closest stored fingerprint (as this lab’s server does) could still link them.'],
  unlinked: ['Not linked', 'text-ok', 'No part of the stable-signal fingerprint matches. This lab could not link the two runs with these signals. Other signals, or your IP address, might still link them.'],
  unknown: ['Not measured', 'text-muted', null],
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

export function ComparisonView({ before, after, control }) {
  const cmp = compareRuns(before, after, control)
  const { scores: s, linkability: l } = cmp
  const changedRows = cmp.rows.filter((r) => r.outcome !== 'unchanged')
  const sameRows = cmp.rows.filter((r) => r.outcome === 'unchanged')
  const [linkLabel, linkTone, linkText] = LINK_TEXT[l.status]
  const componentLabel = (k) => ({ canvas: 'Canvas', 'webgl.identity': 'WebGL strings', 'webgl.params': 'WebGL limits', 'webgl.image': 'WebGL drawing', audio: 'Audio', device: 'Device properties', fonts: 'Fonts', client_hints: 'Client Hints' })[k] || k

  return (
    <div className="space-y-4" data-testid="comparison">
      <div className="rounded-md border border-line bg-surface-2 p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="label">Summary</span>
          <SourceTag kind="inferred" />
        </div>
        <p className="text-sm text-fg">{summarise(cmp)}</p>
      </div>

      {cmp.caveats.length > 0 && (
        <div className="rounded-md border border-l-[3px] border-line border-l-warn bg-surface px-4 py-3">
          <div className="label mb-1">Read with care</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">
            {cmp.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="1. Exposure" source="inferred">
          <p className="font-mono text-xl font-semibold text-fg">
            {s.readableBefore} → {s.readableAfter} <span className="font-sans text-sm font-normal text-muted">signals readable</span>
          </p>
          <p className="mt-1">
            Estimated entropy {fmtBits(s.before.uniqueness.conservativeBits)}–{fmtBits(s.before.uniqueness.upperBits)} → {fmtBits(s.after.uniqueness.conservativeBits)}–{fmtBits(s.after.uniqueness.upperBits)} bits.
          </p>
          <p className="mt-2 text-xs text-muted">
            The entropy estimate counts only the {Object.keys(PRIORS).length} signal types with published population data (2010 figures). A blocked or randomized canvas lowers real exposure without moving this number. A changed value (for example a spoofed timezone) keeps the same estimate, because the estimate is about the type of signal, not your value.
          </p>
        </Card>

        <Card title="2. Linkability" source="inferred">
          <p className={`font-mono text-xl font-semibold ${linkTone}`}>{linkLabel}</p>
          <p className="mt-1">{linkText || l.reason}</p>
          {l.status !== 'unknown' && (
            <p className="mt-2 text-xs text-muted">
              {l.matching.length > 0 && <>Same: {l.matching.map(componentLabel).join(', ')}. </>}
              {l.differing.length > 0 && <>Different: {l.differing.map(componentLabel).join(', ')}. </>}
              {l.onlyBefore.length + l.onlyAfter.length > 0 && <>Present in only one run: {[...l.onlyBefore, ...l.onlyAfter].map(componentLabel).join(', ')}.</>}
            </p>
          )}
        </Card>

        <Card title="3. Detectability" source="inferred">
          <p className="font-mono text-xl font-semibold text-fg">
            {cmp.detectable.length} <span className="font-sans text-sm font-normal text-muted">change(s) a website can see</span>
          </p>
          <p className="mt-1">
            {cmp.detectable.length
              ? `${cmp.detectable.map((r) => r.label).join(', ')}: this lab detected the protection, so a tracker can too.`
              : 'No signal became blocked, randomized or altered.'}
          </p>
          {cmp.counts.changed > 0 && <p className="mt-1">Changed values can give a protection away too, when they are standardised values that few real devices report. See “Findings that appeared” below.</p>}
          <p className="mt-2 text-xs text-muted">
            A visible protection is information. Whether it makes you rarer depends on how many other people use the same protection; the lab has no population data for that and does not guess.
          </p>
        </Card>
      </div>

      {cmp.network && (
        <Card title="Network observations" source="server">
          <ul className="space-y-0.5">
            <li>
              Address seen by the lab’s server: {cmp.network.clientIp == null ? 'not recorded in both runs' : cmp.network.clientIp ? 'the same in both runs' : 'different'}
            </li>
            <li>DNS resolver: {cmp.network.resolver == null ? 'not recorded in both runs' : cmp.network.resolver ? 'the same in both runs' : 'different'}</li>
            <li>
              EDNS Client Subnet forwarded: {String(cmp.network.ecsBefore ?? 'not measured')} → {String(cmp.network.ecsAfter ?? 'not measured')}
            </li>
          </ul>
          <p className="mt-2 text-xs text-muted">Addresses are compared by their SHA-256 hashes; the addresses themselves were not saved.</p>
        </Card>
      )}

      <section className="panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-fg">Signal by signal</h4>
          <SourceTag kind="browser" />
          <span className="text-xs text-muted">values as measured in each run; the outcome is inferred</span>
        </div>
        <div className="mt-3 divide-y divide-line">
          {[...changedRows, ...sameRows].map((r) => (
            <div key={r.id} className="grid gap-x-4 gap-y-1 py-2 text-[13px] sm:grid-cols-[minmax(9rem,1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_9rem]">
              <div className="font-medium text-fg">{r.label}</div>
              <div>
                <span className="text-xs text-muted sm:hidden">Before: </span>
                {cell(r.before)}
              </div>
              <div>
                <span className="text-xs text-muted sm:hidden">After: </span>
                {cell(r.after)}
              </div>
              <div className="sm:text-right">
                <Badge tone={OUTCOMES[r.outcome].tone}>{OUTCOMES[r.outcome].label}</Badge>
                {r.noisy && <span className="mt-0.5 block text-[11px] text-warn">also changed in the control run</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {(cmp.newFindings.length > 0 || cmp.goneFindings.length > 0) && (
        <section className="panel grid gap-4 p-4 sm:grid-cols-2">
          <div>
            <div className="label mb-1">Findings that appeared</div>
            <ul className="space-y-1 text-sm text-fg-2">
              {cmp.newFindings.map((f) => (
                <li key={`${f.experiment}:${f.id}`}>
                  {f.title}
                  {f.noisy && <span className="block text-[11px] text-warn">also differs between the before and control runs</span>}
                </li>
              ))}
              {!cmp.newFindings.length && <li className="text-muted">none</li>}
            </ul>
          </div>
          <div>
            <div className="label mb-1">Findings that disappeared</div>
            <ul className="space-y-1 text-sm text-fg-2">
              {cmp.goneFindings.map((f) => (
                <li key={`${f.experiment}:${f.id}`}>
                  {f.title}
                  {f.noisy && <span className="block text-[11px] text-warn">also differs between the before and control runs</span>}
                </li>
              ))}
              {!cmp.goneFindings.length && <li className="text-muted">none</li>}
            </ul>
          </div>
        </section>
      )}
    </div>
  )
}
