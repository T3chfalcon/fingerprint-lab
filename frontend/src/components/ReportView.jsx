/**
 * The report as a document. It renders only what is in the report object, so
 * the printed PDF and the JSON download always contain the same findings.
 */
const fmtDate = (iso) => new Date(iso).toLocaleString()

function H2({ children }) {
  return <h2 className="report-h2 mt-8 mb-2 border-b border-line pb-1 text-lg font-semibold text-fg">{children}</h2>
}
function H3({ children }) {
  return <h3 className="mt-5 mb-1.5 text-[15px] font-semibold text-fg">{children}</h3>
}

function Table({ head, rows, mono = [] }) {
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className={`report-table w-full border-collapse text-left text-[12.5px] print:min-w-0 ${(head?.length || 2) >= 4 ? 'min-w-[32rem]' : ''}`}>
        {head && (
          <thead>
            <tr className="border-b border-line-strong text-muted">
              {head.map((h) => (
                <th key={h} className="py-1 pr-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line align-top">
              {r.map((c, j) => (
                <td key={j} className={`py-1 pr-3 ${mono.includes(j) ? 'font-mono text-[11.5px] [overflow-wrap:anywhere]' : ''} ${j === 0 ? 'text-fg' : 'text-fg-2'}`}>
                  {c ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RunSection({ run, redacted }) {
  const e = run.environment
  const x = run.exposure
  return (
    <section className="report-run">
      <H3>
        {/^[AB](\s|$)/.test(run.ref) ? `Run ${run.ref}` : `${run.ref} run`}: {run.name}
      </H3>
      <Table
        rows={[
          ['Saved', `${fmtDate(run.createdAt)}${run.imported ? ' (imported from a file)' : ''}`],
          ['Role', run.role],
          ['Browser', [e.browser, e.version].filter(Boolean).join(' ') || 'unknown'],
          ['Engine and operating system', [e.engine, e.os].filter(Boolean).join(', ') || 'unknown'],
          ['Automated or headless', e.automated == null ? 'not recorded' : e.automated ? 'yes' : 'no'],
          ...(redacted ? [] : [['Device name', e.deviceLabel || 'not given'], ['User-Agent', e.userAgent || 'not recorded']]),
          ['How the browser was identified', e.basis.join('. ')],
          ['Experiments run', run.experiments.join(', ') || 'none'],
          ['Experiments not run', run.missingExperiments.join(', ') || 'none'],
          ...(run.note ? [['Note', run.note]] : []),
        ]}
      />
      <p className="mt-3 text-sm text-fg-2">
        <span className="font-semibold text-fg">Exposure:</span> {x.exposed + x.modified} of {x.total} signals readable ({x.modified} of them altered by the browser), {x.randomized} randomized, {x.restricted} unavailable. Estimated entropy {x.entropyBits.low}–{x.entropyBits.high} bits, which is {x.identityExposurePercent.low}–{x.identityExposurePercent.high}% of the information needed to single out one person ({x.identityExposurePercent.level.toLowerCase()}, based on the lower figure). Not counted in the estimate, for lack of published data: {x.notQuantified.join(', ') || 'none'}.
      </p>
      <p className="mt-3 mb-1 text-xs font-semibold tracking-wide text-muted uppercase">Signals</p>
      <Table head={['Signal', 'Experiment', 'Status', redacted ? 'Reason if unavailable' : 'Value or reason', 'Source']} mono={[3]} rows={run.signals.map((s) => [s.label, s.experiment, s.status, s.unavailableBecause || (redacted ? '' : s.value ?? (s.status === 'readable' ? 'hidden (stored as a hash)' : '')), s.source])} />
      {run.findings.length > 0 && (
        <>
          <p className="mt-3 mb-1 text-xs font-semibold tracking-wide text-muted uppercase">Findings</p>
          <Table head={['Finding', 'Experiment', 'Severity', 'Source']} rows={run.findings.map((f) => [f.title, f.experiment, f.severity, f.source])} />
        </>
      )}
    </section>
  )
}

function DefenceDetails({ c }) {
  return (
    <>
      <p className="text-sm text-fg-2">
        Readable signals: {c.readableSignals.before} before, {c.readableSignals.after} after. Stable-signal fingerprint: {{ linked: 'identical (linked)', partial: 'partly identical', unlinked: 'no part identical', unknown: 'not measured in both runs' }[c.linkability.status]}
        {c.linkability.matching.length > 0 && ` (same: ${c.linkability.matching.join(', ')})`}. Protections a page can see after the change: {c.detectable.join(', ') || 'none detected'}. Control run included: {c.control ? 'yes' : 'no'}.
      </p>
      <H3>Signal by signal</H3>
      <Table head={['Signal', 'Before', 'After', 'Outcome']} mono={[1, 2]} rows={c.rows.map((r) => [r.label, r.before, r.after, r.outcome + (r.alsoChangedInControl ? ' (also changed in control)' : '')])} />
      {(c.findingsAppeared.length > 0 || c.findingsDisappeared.length > 0) && (
        <>
          <H3>Findings that changed</H3>
          <Table
            head={['Finding', 'Change']}
            rows={[...c.findingsAppeared.map((f) => [f.title, `appeared${f.alsoInControl ? ' (also differs in control)' : ''}`]), ...c.findingsDisappeared.map((f) => [f.title, `disappeared${f.alsoInControl ? ' (also differs in control)' : ''}`])]}
          />
        </>
      )}
    </>
  )
}

function BrowserDetails({ c }) {
  const ex = (e) => `${e.readable} of ${e.total} readable; ${e.altered} altered, ${e.randomized} randomized, ${e.blocked} blocked, ${e.notImplemented} not implemented`
  return (
    <>
      <H3>Is this a fair comparison?</H3>
      <Table head={['Check', 'A', 'B', 'Result']} mono={[1, 2]} rows={c.fairness.map((f) => [f.check, f.a, f.b, f.status])} />
      <H3>Exposure, linkability and detectability</H3>
      <Table
        head={['Measure', 'A', 'B']}
        rows={[
          ['Exposure', ex(c.exposure.a), ex(c.exposure.b)],
          ['Protections a page can see', c.detectable.a.join(', ') || 'none detected', c.detectable.b.join(', ') || 'none detected'],
        ]}
      />
      <p className="mt-2 text-sm text-fg-2">
        Stable-signal fingerprint: {{ linked: 'identical', partial: 'partly identical', unlinked: 'no part identical', unknown: 'not measured in both runs' }[c.linkability.status]}
        {c.linkability.matching.length > 0 && ` (same: ${c.linkability.matching.join(', ')})`}.
      </p>
      <H3>Likely causes of the differences</H3>
      <Table head={['Cause', 'Signals']} rows={Object.entries(c.causes).map(([k, n]) => [k, n])} />
      <H3>Signal by signal</H3>
      <Table head={['Signal', 'A', 'B', 'Outcome', 'Likely cause']} mono={[1, 2]} rows={c.rows.map((r) => [r.label, r.a, r.b, r.outcome, (r.cause || '') + (r.variedInRepeats ? ' (varied in repeats)' : '')])} />
    </>
  )
}

export function ReportView({ report }) {
  const c = report.comparison
  return (
    <article id="report" className="report-doc panel p-6 print:border-0 print:p-0 print:shadow-none" aria-label="Report">
      <div className="text-xs tracking-wide text-muted uppercase">Fingerprint Lab research report · {report.typeLabel}</div>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg">{report.title}</h1>
      <p className="mt-1 text-sm text-muted">
        Generated {fmtDate(report.generatedAt)} · measurement method version {report.generator.methodVersion} · report format {report.format} v{report.version}
      </p>
      <p className="mt-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-fg-2 print:bg-transparent">
        {report.redacted
          ? 'Identifying values are left out of this report: it shows which signals were readable, altered, randomized or unavailable, but not their values, the User-Agent string or device names.'
          : 'This report includes measured values such as the User-Agent, timezone and screen size. Treat it as personal data before sharing it. IP addresses and the HSTS identifier are never included.'}
      </p>
      {report.authorNote && (
        <p className="mt-3 text-sm text-fg-2">
          <span className="font-semibold text-fg">Author’s note:</span> {report.authorNote}
        </p>
      )}

      <H2>What this report shows</H2>
      <p className="text-sm text-fg-2">
        Fingerprinting is a way for websites to recognise a browser from its properties, without cookies. This report lists what the Fingerprint Lab measured in the run{report.runs.length > 1 ? 's' : ''} below: which properties a website could read, which the browser protected, and {c ? 'how the runs compare' : 'how identifying the readable properties are estimated to be'}. Every result comes from these runs; nothing is taken from other sources.
      </p>

      {c && (
        <>
          <H2>Summary</H2>
          <p className="text-sm text-fg">{c.summary}</p>
        </>
      )}

      <H2>{report.runs.length > 1 ? 'Runs' : 'Run'}</H2>
      {report.runs.map((r) => (
        <RunSection key={r.ref} run={r} redacted={report.redacted} />
      ))}

      {c && (
        <>
          <H2>Comparison</H2>
          {c.kind === 'defence' ? <DefenceDetails c={c} /> : <BrowserDetails c={c} />}
        </>
      )}

      <H2>Limitations</H2>
      <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">
        {report.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>

      <H2>Terms used</H2>
      <dl className="space-y-1.5 text-sm">
        {report.glossary.map(([term, def]) => (
          <div key={term}>
            <dt className="inline font-semibold text-fg">{term}: </dt>
            <dd className="inline text-fg-2">{def}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-xs text-muted">The full method is described in the lab’s Methodology section and METHODOLOGY.md. This report was generated in the browser from saved runs; it was not sent to any server.</p>
    </article>
  )
}
