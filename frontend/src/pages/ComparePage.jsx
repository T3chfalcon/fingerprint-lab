import { useMemo, useState } from 'react'
import { BrowserComparisonView } from '../components/BrowserComparisonView'
import { RunSelect, SaveForm, SavedRuns, Step } from '../components/RunTools'
import { PageHeader } from '../components/ui'
import { href } from '../router'

const WORKFLOW = [
  'In browser A, run the experiments and save the run (here or in the Defence Lab). Give it a device name.',
  'Export it to a file (Saved runs → Export).',
  'In browser B, open this lab, run the same experiments and save the run, with the same device name if it is the same computer.',
  'Export that run too.',
  'In either browser, import both files (Saved runs → Import from file).',
  'Choose browser A and browser B below. For a fairer test, also save and choose a repeat run of each browser.',
  'Read the fair-comparison checks first, then the four results and their limitations.',
]

function Pick({ runs }) {
  const sorted = useMemo(() => [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [runs])
  const [p, setP] = useState({ a: null, b: null, ra: null, rb: null })
  const find = (id) => runs.find((r) => r.id === id) || null
  const set = (k) => (v) => setP((x) => ({ ...x, [k]: v }))
  const a = find(p.a)
  const b = find(p.b)
  const ids = [p.a, p.b, p.ra, p.rb].filter(Boolean)
  const duplicate = new Set(ids).size !== ids.length

  if (runs.length < 2) return <p className="text-sm text-muted">Save or import at least two runs to compare them.</p>
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <RunSelect label="Browser A" runs={sorted} value={p.a} onChange={set('a')} />
        <RunSelect label="Browser B" runs={sorted} value={p.b} onChange={set('b')} />
        <RunSelect label="Repeat run of A (optional)" runs={sorted} value={p.ra} optional onChange={set('ra')} />
        <RunSelect label="Repeat run of B (optional)" runs={sorted} value={p.rb} optional onChange={set('rb')} />
      </div>
      {duplicate && <p className="text-sm text-warn">The same run is chosen twice. Each choice must be a different run.</p>}
      {a && b && !duplicate ? <BrowserComparisonView a={a} b={b} repeatA={find(p.ra)} repeatB={find(p.rb)} /> : !duplicate && <p className="text-sm text-muted">Choose a run for browser A and for browser B.</p>}
    </div>
  )
}

export function ComparePage({ results, derived, correlation, scores, runAll, runningAll, saved }) {
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Browser Comparison" title="How do different browsers compare?">
        <p>Compare runs you collected yourself in different browsers, side by side. The lab shows what each browser exposes, whether the runs could be connected, which protections are visible, and which differences come from the browser engine or your device rather than a protection.</p>
        <p className="mt-2 text-sm text-muted">
          There are no pre-filled or assumed browser results: only runs you saved or imported. The lab does not rank browsers. Two runs cannot show that one browser is more private than another in general.
        </p>
      </PageHeader>

      <Step n={1} title="How it works">
        <ol className="max-w-[72ch] list-decimal space-y-1 pl-5 text-sm text-fg-2">
          {WORKFLOW.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ol>
        <p className="max-w-[72ch] text-sm text-fg-2">
          Runs move between browsers only as files that you export and import. Nothing is uploaded, and there is no central database. Runs from the{' '}
          <a className="text-accent underline" href={href('/defence')}>
            Defence Lab
          </a>{' '}
          can be compared here too.
        </p>
      </Step>

      <Step n={2} title="Save a run from this browser">
        <SaveForm initialRole="browser" results={results} derived={derived} correlation={correlation} scores={scores} saved={saved} runAll={runAll} runningAll={runningAll} />
      </Step>

      <Step n={3} title="Saved runs">
        <SavedRuns saved={saved} />
      </Step>

      <Step n={4} title="Compare two browsers">
        <Pick runs={saved.runs} />
      </Step>
    </div>
  )
}
