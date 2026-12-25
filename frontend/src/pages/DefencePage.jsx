import { useMemo, useState } from 'react'
import { ComparisonView } from '../components/ComparisonView'
import { RunSelect, SaveForm, SavedRuns, Step } from '../components/RunTools'
import { newest } from '../lib/runFiles'
import { PageHeader } from '../components/ui'
import { DEFENCES, DEFENCE_BY_ID } from '../content/defences'
import { EXPERIMENTS } from '../content/experiments'
import { href } from '../router'

function Guide({ defenceId, setDefenceId }) {
  const d = DEFENCE_BY_ID[defenceId]
  return (
    <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <div role="radiogroup" aria-label="Protection to test" className="flex flex-wrap gap-1.5 md:flex-col">
        {DEFENCES.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === defenceId}
            onClick={() => setDefenceId(x.id)}
            className={`rounded-md border px-3 py-1.5 text-left text-sm ${x.id === defenceId ? 'border-accent bg-accent-soft font-medium text-fg' : 'border-line text-fg-2 hover:bg-surface-2'}`}
          >
            {x.name}
          </button>
        ))}
      </div>
      <div className="panel p-4">
        <h3 className="text-[15px] font-semibold text-fg">{d.name}</h3>
        <p className="mt-0.5 text-xs text-muted">Browsers: {d.browsers}</p>
        <p className="mt-2 text-sm text-fg-2">
          <span className="font-semibold text-fg">Designed to: </span>
          {d.designedTo}
        </p>
        {d.wipesStorage && (
          <p className="mt-3 rounded-md border border-l-[3px] border-line border-l-warn px-3 py-2 text-sm text-fg-2">
            <span className="font-semibold text-warn">Export first.</span> This change can hide or erase the runs saved on this page. Export the “Before” run to a file before you make it, and import it afterwards.
          </p>
        )}
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-fg-2">
          {d.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-3 text-sm text-fg-2">
          <span className="font-semibold text-fg">Experiments to run: </span>
          {d.experiments.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <a className="text-accent underline" href={href(`/experiments/${id}`)}>
                {EXPERIMENTS[id].short}
              </a>
            </span>
          ))}
          . Run the same experiments before and after.
        </p>
      </div>
    </div>
  )
}

function Compare({ runs }) {
  const sorted = useMemo(() => [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [runs])
  const [pick, setPick] = useState({ before: null, after: null, control: null })
  const find = (id) => runs.find((r) => r.id === id) || null
  // Default to the newest "before" and "after" runs until the user chooses.
  const beforeId = pick.before ?? newest(runs, 'before')?.id ?? null
  const afterId = pick.after ?? newest(runs, 'after')?.id ?? null
  const before = find(beforeId)
  const after = find(afterId)
  const control = find(pick.control)

  if (runs.length < 2) return <p className="text-sm text-muted">Save at least two runs (a “Before” and an “After”) to compare them.</p>
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <RunSelect label="Before" runs={sorted} value={beforeId} onChange={(v) => setPick((p) => ({ ...p, before: v }))} />
        <RunSelect label="After" runs={sorted} value={afterId} onChange={(v) => setPick((p) => ({ ...p, after: v }))} />
        <RunSelect label="Control (optional)" runs={sorted} value={pick.control} optional onChange={(v) => setPick((p) => ({ ...p, control: v }))} />
      </div>
      {before && after && before.id === after.id && <p className="text-sm text-warn">“Before” and “After” are the same run.</p>}
      {before && after && before.id !== after.id ? (
        <ComparisonView before={before} after={after} control={control && control.id !== before.id && control.id !== after.id ? control : null} />
      ) : (
        !(before && after) && <p className="text-sm text-muted">Choose a “Before” and an “After” run.</p>
      )}
    </div>
  )
}

export function DefencePage({ results, derived, correlation, scores, runAll, runningAll, saved }) {
  const [defenceId, setDefenceId] = useState(DEFENCES[0].id)
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="Defence Lab" title="Does your privacy protection actually work?">
        <p>
          Run the experiments, save the result, change one browser setting, run them again, and compare. The comparison shows what the protection blocked, what it changed, whether a tracker could still link the two runs, and whether websites can see the protection itself.
        </p>
        <p className="mt-2 text-sm text-muted">
          Everything here uses your own measurements. The lab does not switch protections on for you and does not predict what they will do.
        </p>
      </PageHeader>

      <Step n={1} title="Choose a protection to test">
        <Guide defenceId={defenceId} setDefenceId={setDefenceId} />
      </Step>

      <Step n={2} title="Run the experiments and save the result">
        <SaveForm key={defenceId} defenceId={defenceId} results={results} derived={derived} correlation={correlation} scores={scores} saved={saved} runAll={runAll} runningAll={runningAll} />
        <p className="max-w-[72ch] text-sm text-fg-2">
          For a fair test, save a <span className="font-medium text-fg">control</span> run too: reload the page and run the same experiments again <em>without</em> changing anything. Signals that change in the control run change on their own, and the comparison will not credit the protection for them.
        </p>
      </Step>

      <Step n={3} title="Saved runs">
        <SavedRuns saved={saved} />
      </Step>

      <Step n={4} title="Compare before and after">
        <Compare runs={saved.runs} />
      </Step>
    </div>
  )
}
