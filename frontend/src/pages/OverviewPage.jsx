import { PageHeader } from '../components/ui'
import { EXPERIMENTS, EXPERIMENT_IDS } from '../content/experiments'
import { href } from '../router'

const PILLARS = [
  ['Show the evidence', 'Every number comes from a real measurement in your browser or an observation by the lab’s own server. Nothing is invented; if a measurement is impossible, the lab says why.'],
  ['Explain the technique', 'Each experiment explains in plain language what is being measured, why it identifies people, and what leaves your browser before anything runs.'],
  ['Test the defence', 'Change a browser setting, run the experiment again, and see whether the protection actually reduced what is exposed — or created a new, rarer trait.'],
]

const AVAILABILITY = [
  ['Experiments', 'Available', 'All five experiments run with real measurements.'],
  ['Defence Lab', 'Available', 'Save runs, change one browser setting, and compare before and after: exposure, linkability and detectability.'],
  ['Browser Comparison', 'Available', 'Compare runs you saved in different browsers, with fair-comparison checks and the likely cause of each difference.'],
  ['Research Reports', 'Available', 'PDF and JSON reports built only from your saved runs, with environment, limitations and an option to leave out identifying values.'],
  ['Scoring', 'Available', 'Four separate measures: complexity, stability, estimated uniqueness and re-identification evidence.'],
]

export function OverviewPage({ results }) {
  return (
    <div className="space-y-12">
      <PageHeader eyebrow="Overview" title="What does your browser reveal about you?">
        <p>
          Fingerprint Lab is an open-source research instrument. It runs real tracking techniques against your own browser, shows what they recover, and lets you test whether your privacy protections work. It is built for researchers, journalists, and anyone who wants evidence rather than claims.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href={href('/experiments')} className="btn-primary">
            Start with the experiments
          </a>
          <a href={href('/about')} className="btn-secondary">
            Read the privacy notice
          </a>
        </div>
      </PageHeader>

      <section className="grid gap-6 md:grid-cols-3">
        {PILLARS.map(([title, text]) => (
          <div key={title}>
            <h2 className="text-sm font-semibold text-fg">{title}</h2>
            <p className="mt-1 text-sm text-fg-2">{text}</p>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Experiments</h2>
        <div className="panel divide-y divide-line">
          {EXPERIMENT_IDS.map((id) => {
            const e = EXPERIMENTS[id]
            const st = results[id]?.status
            return (
              <a key={id} href={href(`/experiments/${id}`)} className="flex items-baseline gap-4 px-4 py-3 hover:bg-surface-2">
                <span className="w-5 font-mono text-xs text-muted">{e.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg">{e.title}</span>
                  <span className="block text-sm text-fg-2">{e.summary}</span>
                </span>
                <span className={`hidden shrink-0 text-xs sm:block ${st === 'done' ? 'text-ok' : 'text-muted'}`}>{st === 'done' ? 'Complete' : 'Not run'}</span>
              </a>
            )
          })}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">What is available today</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th className="py-2 pr-4 font-medium">Area</th>
              <th className="py-2 pr-4 font-medium">Status</th>
              <th className="py-2 font-medium">Description</th>
            </tr>
          </thead>
          <tbody>
            {AVAILABILITY.map(([area, status, desc]) => (
              <tr key={area} className="border-b border-line align-top">
                <td className="py-2 pr-4 font-medium text-fg">{area}</td>
                <td className={`py-2 pr-4 ${status === 'Available' ? 'text-ok' : 'text-muted'}`}>{status}</td>
                <td className="py-2 text-fg-2">{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
