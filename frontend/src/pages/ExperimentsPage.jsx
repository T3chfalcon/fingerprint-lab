import { PageHeader } from '../components/ui'
import { ReidentificationPanel } from '../components/ReidentificationPanel'
import { ScoresPanel } from '../components/ScoreViews'
import { EXPERIMENTS, EXPERIMENT_IDS } from '../content/experiments'
import { href } from '../router'

export function ExperimentsPage({ results, derived, signals, scores, runAll, runningAll, correlation, reid, onReidResult }) {
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Experiments" title="Five experiments, run in your browser">
        <p>Open an experiment to read what it does before running it, or run all five in order. Results stay in this tab until you reload the page.</p>
        <div className="mt-4">
          <button type="button" className="btn-primary" onClick={runAll} disabled={runningAll}>
            {runningAll ? 'Running…' : 'Run all experiments'}
          </button>
          <span className="ml-3 text-xs text-muted">Runs all five. The optional STUN request runs only if you enabled it on the WebRTC experiment page.</span>
        </div>
      </PageHeader>


      <section>
        <div className="panel divide-y divide-line">
          {EXPERIMENT_IDS.map((id) => {
            const e = EXPERIMENTS[id]
            const r = results[id]
            const flags = derived[id].flags
            const crit = flags.filter((f) => f.severity === 'critical').length
            const warn = flags.filter((f) => f.severity === 'warning').length
            return (
              <a key={id} href={href(`/experiments/${id}`)} className="flex items-baseline gap-4 px-4 py-3.5 hover:bg-surface-2">
                <span className="w-5 font-mono text-xs text-muted">{e.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg">{e.title}</span>
                  <span className="block text-sm text-fg-2">{e.summary}</span>
                </span>
                <span className="shrink-0 text-right text-xs">
                  {r?.status === 'done' ? (
                    <span className="text-fg-2">
                      {crit > 0 && <span className="text-crit">{crit} critical · </span>}
                      {warn > 0 && <span className="text-warn">{warn} warning{warn > 1 ? 's' : ''} · </span>}
                      <span className="text-ok">complete</span>
                    </span>
                  ) : r?.status === 'running' ? (
                    <span className="text-accent">running…</span>
                  ) : r?.status === 'error' ? (
                    <span className="text-crit">failed</span>
                  ) : (
                    <span className="text-muted">not run</span>
                  )}
                </span>
              </a>
            )
          })}
        </div>
      </section>

      <ScoresPanel scores={scores} signals={signals} />

      <ReidentificationPanel correlation={correlation} result={reid} onResult={onReidResult} />
    </div>
  )
}
