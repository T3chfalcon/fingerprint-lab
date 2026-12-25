import { useMemo, useState } from 'react'
import { ReportView } from '../components/ReportView'
import { RunSelect, SavedRuns, Step } from '../components/RunTools'
import { PageHeader } from '../components/ui'
import { REPORT_TYPES, buildReport, reportJson } from '../lib/report'
import { LIMITS } from '../lib/runs'
import { href } from '../router'

const SLOTS = {
  run: [['main', 'Run', true]],
  defence: [
    ['before', 'Before', true],
    ['after', 'After', true],
    ['control', 'Control (optional)', false],
  ],
  browsers: [
    ['a', 'Browser A', true],
    ['b', 'Browser B', true],
    ['repeatA', 'Repeat run of A (optional)', false],
    ['repeatB', 'Repeat run of B (optional)', false],
  ],
}

function downloadJson(report) {
  const blob = new Blob([reportJson(report)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `fingerprint-lab-report-${report.generatedAt.slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function ReportsPage({ saved }) {
  const [type, setType] = useState('run')
  const [pick, setPick] = useState({})
  const [redact, setRedact] = useState(true)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [report, setReport] = useState(null)
  const [error, setError] = useState(null)
  const sorted = useMemo(() => [...saved.runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [saved.runs])
  const find = (id) => saved.runs.find((r) => r.id === id) || null

  const slots = SLOTS[type]
  const ids = slots.map(([k]) => pick[k]).filter(Boolean)
  const duplicate = new Set(ids).size !== ids.length
  const ready = slots.every(([k, , required]) => !required || pick[k]) && !duplicate

  const generate = () => {
    setError(null)
    try {
      const runs = Object.fromEntries(slots.map(([k]) => [k, find(pick[k])]))
      setReport(buildReport({ type, runs, redact, title, note }))
    } catch (e) {
      setReport(null)
      setError(String(e?.message || e))
    }
  }

  return (
    <div className="space-y-10">
      <div className="print:hidden">
        <PageHeader eyebrow="Research Reports" title="Turn your results into a report">
          <p>Build a readable report from runs you saved, then save it as a PDF or download it as JSON. A report contains only what was measured in those runs, with the browser and environment, the limitations, and plain-language definitions.</p>
          <p className="mt-2 text-sm text-muted">
            Reports are generated in your browser. Nothing is uploaded. Save runs on the{' '}
            <a className="text-accent underline" href={href('/defence')}>
              Defence Lab
            </a>{' '}
            or{' '}
            <a className="text-accent underline" href={href('/compare')}>
              Browser Comparison
            </a>{' '}
            pages first.
          </p>
        </PageHeader>
      </div>

      <div className="space-y-10 print:hidden">
        <Step n={1} title="Choose what the report is about">
          <div role="radiogroup" aria-label="Report type" className="flex flex-wrap gap-1.5">
            {Object.entries(REPORT_TYPES).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={type === k}
                onClick={() => {
                  setType(k)
                  setPick({})
                  setReport(null)
                }}
                className={`rounded-md border px-3 py-1.5 text-sm ${type === k ? 'border-accent bg-accent-soft font-medium text-fg' : 'border-line text-fg-2 hover:bg-surface-2'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Step>

        <Step n={2} title="Choose the runs">
          {saved.runs.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {slots.map(([k, label, required]) => (
                <RunSelect
                  key={`${type}-${k}`}
                  label={label}
                  runs={sorted}
                  value={pick[k] || null}
                  optional={!required}
                  onChange={(v) => {
                    setPick((p) => ({ ...p, [k]: v }))
                    setReport(null)
                  }}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">No saved runs yet. Save or import runs first.</p>
          )}
          {duplicate && <p className="text-sm text-warn">The same run is chosen twice. Each choice must be a different run.</p>}
          <details className="text-sm text-fg-2">
            <summary className="cursor-pointer text-accent">Import or manage saved runs</summary>
            <div className="mt-3">
              <SavedRuns saved={saved} />
            </div>
          </details>
        </Step>

        <Step n={3} title="Options">
          <div className="panel space-y-3 p-4">
            <label className="flex items-start gap-2 text-sm text-fg-2">
              <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={redact} onChange={(e) => (setRedact(e.target.checked), setReport(null))} />
              <span>
                <span className="font-medium text-fg">Leave out identifying values</span> (recommended before sharing). The report then shows each signal’s status but not its value, and omits the User-Agent string, device names and run notes.
              </span>
            </label>
            <label className="block text-sm text-fg-2">
              <span className="label mb-1 block">Title (optional)</span>
              <input className="input w-full" value={title} maxLength={LIMITS.maxName} placeholder="A title is generated from the runs if left empty" onChange={(e) => (setTitle(e.target.value), setReport(null))} />
            </label>
            <label className="block text-sm text-fg-2">
              <span className="label mb-1 block">Author’s note (optional, printed as written)</span>
              <textarea className="input w-full" rows={2} value={note} maxLength={LIMITS.maxText} onChange={(e) => (setNote(e.target.value), setReport(null))} />
            </label>
            <button type="button" className="btn-primary" disabled={!ready} onClick={generate}>
              Generate report
            </button>
            {error && <p className="text-sm text-crit">Could not generate the report: {error}</p>}
          </div>
        </Step>
      </div>

      {report && (
        <section aria-labelledby="step-4" className="space-y-3">
          <div className="space-y-3 print:hidden">
            <h2 id="step-4" className="text-base font-semibold text-fg">
              <span className="mr-2 font-mono text-sm text-muted">4</span>
              Review and export
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary" onClick={() => window.print()}>
                Save as PDF
              </button>
              <button type="button" className="btn-secondary" onClick={() => downloadJson(report)}>
                Download JSON
              </button>
              <span className="text-xs text-muted">“Save as PDF” opens your browser’s print dialog: choose “Save as PDF” as the printer. The PDF and the JSON contain the same results.</span>
            </div>
          </div>
          <ReportView report={report} />
        </section>
      )}
    </div>
  )
}
