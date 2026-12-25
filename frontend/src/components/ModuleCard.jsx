import { Breakdown } from './Breakdown'
import { BulletList, FlagList, RichText, SourceLegend, StatusText } from './ui'
import { EXPERIMENTS } from '../content/experiments'
import { fmtMs } from '../lib/format'

/**
 * Layout for one experiment page:
 *   1. title + one-line question
 *   2. plain-English introduction, what is measured, what leaves the browser
 *   3. run controls
 *   4. findings and results
 *   5. technical breakdown and remediation
 */
export function ModuleCard({ id, state, onRun, flags, breakdown, toolbar, introExtra, children, emptyHint, alwaysShowChildren = false }) {
  const meta = EXPERIMENTS[id]
  const status = state?.status || 'idle'
  const running = status === 'running'

  return (
    <article id={id} className="space-y-8">
      <header className="max-w-[68ch]">
        <div className="label">Experiment {meta.number} of 5</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg">{meta.title}</h1>
        <p className="mt-1.5 text-fg-2">{meta.summary}</p>
      </header>

      <section className="space-y-5" aria-label="About this experiment">
        <div className="prose-lab">
          {meta.intro.map((p, i) => (
            <p key={i}>
              <RichText text={p} />
            </p>
          ))}
        </div>
        {meta.modes && (
          <div className="max-w-[68ch]">
            <h2 className="mb-2 text-sm font-semibold text-fg">Modes</h2>
            <BulletList items={meta.modes} />
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="panel p-4">
            <h2 className="mb-2 text-sm font-semibold text-fg">What this experiment measures</h2>
            <BulletList items={meta.measures} />
          </div>
          <div className="panel p-4">
            <h2 className="mb-2 text-sm font-semibold text-fg">What leaves your browser</h2>
            <BulletList items={meta.leaves} />
          </div>
        </div>
        {meta.limitations && (
          <p className="max-w-[68ch] text-sm text-fg-2">
            <span className="font-semibold text-fg">Limitations: </span>
            {meta.limitations}
          </p>
        )}
        {introExtra}
      </section>

      <section aria-label="Run" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 border-y border-line py-3">
          <button type="button" className="btn-primary" onClick={onRun} disabled={running}>
            {status === 'done' ? 'Run again' : 'Run experiment'}
          </button>
          <StatusText status={status} />
          {state?.ms != null && status === 'done' && <span className="font-mono text-xs text-muted">{fmtMs(state.ms, 0)}</span>}
          {toolbar && <div className="ml-auto flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>

        {status === 'error' && (
          <div role="alert" className="rounded-md border border-l-[3px] border-line border-l-crit bg-surface px-3 py-2 text-sm">
            <span className="font-semibold text-crit">The experiment failed. </span>
            <span className="font-mono text-xs text-fg-2">{state.error}</span>
          </div>
        )}
        {flags?.length > 0 && (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-fg">Findings</h2>
            <FlagList flags={flags} />
          </div>
        )}
        {!state?.data && status !== 'error' && (
          <p className="text-sm text-muted">{running ? 'Collecting measurements…' : emptyHint || 'No results yet. Run the experiment to collect measurements from this browser.'}</p>
        )}
        {(state?.data || alwaysShowChildren) && (
          <div className="space-y-4">
            <SourceLegend />
            {children}
          </div>
        )}
      </section>

      <Breakdown content={breakdown} />
    </article>
  )
}
