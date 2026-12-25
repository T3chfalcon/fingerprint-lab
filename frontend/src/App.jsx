import { useCallback, useEffect, useMemo, useState } from 'react'
import { EXPERIMENT_IDS } from './content/experiments'
import { AppShell } from './layout/AppShell'
import { apiGet } from './lib/api'
import { computeScores } from './lib/scoring'
import { MODULE_DEFS } from './modules/definitions'
import { HardwareModule } from './modules/HardwareModule'
import { HstsModule } from './modules/HstsModule'
import { NetworkModule } from './modules/NetworkModule'
import { RenderingModule } from './modules/RenderingModule'
import { TimingModule } from './modules/TimingModule'
import { AboutPage } from './pages/AboutPage'
import { ComparePage } from './pages/ComparePage'
import { DefencePage } from './pages/DefencePage'
import { ReportsPage } from './pages/ReportsPage'
import { ExperimentsPage } from './pages/ExperimentsPage'
import { MethodologyPage } from './pages/MethodologyPage'
import { OverviewPage } from './pages/OverviewPage'
import { buildCorrelationFingerprint } from './lib/fingerprint'
import { useSavedRuns } from './lib/useSavedRuns'
import { href, useRoute } from './router'

const MODULE_COMPONENTS = {
  hsts: HstsModule,
  timing: TimingModule,
  network: NetworkModule,
  rendering: RenderingModule,
  hardware: HardwareModule,
}

/** Derive signals/flags; a bug in one module's mapping must not blank the page, but must be visible. */
function derive(id, data) {
  const out = { signals: [], flags: [] }
  for (const key of ['signals', 'flags']) {
    try {
      out[key] = MODULE_DEFS[id][key](data)
    } catch (e) {
      console.error(`[${id}] failed to derive ${key}`, e)
      if (key === 'flags') out.flags = [{ id: `${id}-derive-error`, severity: 'warning', title: 'Could not interpret these results', detail: String(e?.message || e) }]
    }
  }
  return out
}

function NotFound({ path }) {
  return (
    <div className="max-w-[68ch]">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 text-fg-2">
        There is no page at <code>{path}</code>. <a className="text-accent underline" href={href('/')}>Go to the overview</a>.
      </p>
    </div>
  )
}

export default function App() {
  const route = useRoute()
  const [results, setResults] = useState({})
  const [runningAll, setRunningAll] = useState(false)
  const [health, setHealth] = useState(null)
  const [correlation, setCorrelation] = useState(null)
  const [reidResult, setReidResult] = useState(null)
  const saved = useSavedRuns()

  useEffect(() => {
    apiGet('/api/health')
      .then(setHealth)
      .catch((e) => setHealth({ status: 'down', error: String(e.message || e) }))
  }, [])

  const run = useCallback(async (id) => {
    setResults((r) => ({ ...r, [id]: { ...r[id], status: 'running', error: null } }))
    const t0 = performance.now()
    try {
      const data = await MODULE_DEFS[id].run()
      setResults((r) => ({ ...r, [id]: { status: 'done', data, ms: performance.now() - t0 } }))
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { status: 'error', error: String(e?.message || e), data: r[id]?.data } }))
    }
  }, [])

  const update = useCallback((id, data) => {
    setResults((r) => ({ ...r, [id]: data ? { ...r[id], status: 'done', data } : { status: 'idle' } }))
  }, [])

  const runAll = async () => {
    setRunningAll(true)
    for (const id of EXPERIMENT_IDS) await run(id)
    setRunningAll(false)
  }

  const derived = useMemo(() => Object.fromEntries(EXPERIMENT_IDS.map((id) => [id, results[id]?.data ? derive(id, results[id].data) : { signals: [], flags: [] }])), [results])
  const signals = useMemo(() => EXPERIMENT_IDS.flatMap((id) => derived[id].signals), [derived])
  // A re-identification result only applies to the fingerprint that was sent.
  const reid = reidResult && correlation && reidResult.fingerprint === correlation.fingerprint ? reidResult : null
  const scores = useMemo(() => computeScores(signals, reid), [signals, reid])

  // The combined hash is computed locally. Sending it is a separate, opt-in action.
  const rendering = results.rendering?.data
  const hardware = results.hardware?.data
  useEffect(() => {
    let cancelled = false
    buildCorrelationFingerprint({ rendering: { data: rendering }, hardware: { data: hardware } })
      .then((c) => !cancelled && setCorrelation(c))
      .catch((e) => {
        console.error('Could not build the correlation fingerprint', e)
        if (!cancelled) setCorrelation(null)
      })
    return () => {
      cancelled = true
    }
  }, [rendering, hardware])

  let page
  const { section, param } = route
  if (section === '/') page = <OverviewPage results={results} />
  else if (section === '/experiments' && param) {
    const Module = MODULE_COMPONENTS[param]
    page = Module ? (
      <Module state={results[param]} flags={derived[param].flags} onRun={() => run(param)} onUpdate={(d) => update(param, d)} />
    ) : (
      <NotFound path={`/experiments/${param}`} />
    )
  } else if (section === '/experiments')
    page = (
      <ExperimentsPage
        results={results}
        derived={derived}
        signals={signals}
        scores={scores}
        runAll={runAll}
        runningAll={runningAll}
        correlation={correlation}
        reid={reid}
        onReidResult={(r) => setReidResult(r ? { ...r, fingerprint: correlation?.fingerprint } : null)}
      />
    )
  else if (section === '/defence')
    page = <DefencePage results={results} derived={derived} correlation={correlation} scores={scores} runAll={runAll} runningAll={runningAll} saved={saved} />
  else if (section === '/compare')
    page = <ComparePage results={results} derived={derived} correlation={correlation} scores={scores} runAll={runAll} runningAll={runningAll} saved={saved} />
  else if (section === '/reports') page = <ReportsPage saved={saved} />
  else if (section === '/methodology') page = <MethodologyPage />
  else if (section === '/about') page = <AboutPage />
  else page = <NotFound path={param} />

  return (
    <AppShell route={route} results={results} health={health} scores={scores} hasSignals={signals.length > 0}>
      {health && health.status !== 'ok' && (
        <div role="alert" className="mb-6 print:hidden rounded-md border border-l-[3px] border-line border-l-crit bg-surface px-4 py-3 text-sm text-fg-2">
          <span className="font-semibold text-crit">The lab’s server is unreachable</span> ({health.error}). Experiments that need the server (HSTS, Timing, WebRTC/headers) will fail; Canvas/WebGL/Audio and Hardware still work. Start it from <code>backend/</code> with <code>uvicorn app.main:app --port 8000</code>.
        </div>
      )}
      {page}
    </AppShell>
  )
}
