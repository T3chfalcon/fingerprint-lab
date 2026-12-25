import { useCallback, useEffect, useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { ModuleCard } from '../components/ModuleCard'
import { Badge, HashLine, Section, SourceTag } from '../components/ui'
import { BREAKDOWNS } from '../content/breakdowns'
import {
  clearDemoCookie,
  clearSimulatedStore,
  fetchConfig,
  getDemoCookie,
  isKnownHstsHost,
  liveWrite,
  loadStore,
  setDemoCookie,
  simWrite,
  slotsFor,
  storageAvailable,
} from '../lib/probes/hsts'
import { getHstsMode, setHstsMode } from './definitions'

function BitCell({ slot, pinned, written, read, active, mode }) {
  const isMarker = slot.index === null
  const on = mode === 'simulation' ? pinned : read === 1
  return (
    <div
      className={`rounded-md border px-1.5 py-1.5 text-center transition-colors ${
        active ? 'border-accent ring-2 ring-accent/30' : 'border-line'
      } ${on ? 'bg-fg text-bg' : 'bg-surface text-fg-2'}`}
      title={`${slot.label} — ${on ? 'HSTS pinned (upgrades to https)' : 'no policy (stays http)'}`}
    >
      <div className="font-mono text-[10px] opacity-70">{isMarker ? 'MARK' : slot.label}</div>
      <div className="mt-0.5 flex items-center justify-center gap-1 font-mono text-sm font-semibold">
        {on ? <Lock className="size-3" /> : <LockOpen className="size-3 opacity-50" />}
        {read ?? written ?? '·'}
      </div>
    </div>
  )
}

export function HstsModule({ state, onRun, onUpdate, flags }) {
  const [config, setConfig] = useState(null)
  const [configError, setConfigError] = useState(null)
  const [mode, setMode] = useState('simulation')
  const [store, setStore] = useState(() => loadStore())
  const [cookie, setCookie] = useState(() => getDemoCookie())
  const [written, setWritten] = useState({})
  const [active, setActive] = useState(null)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState([])
  const [lastWrite, setLastWrite] = useState(null)
  const [storageOk] = useState(storageAvailable)

  useEffect(() => {
    fetchConfig()
      .then((c) => {
        setConfig(c)
        setMode(getHstsMode(c))
      })
      .catch((e) => setConfigError(String(e.message || e)))
  }, [])

  // Refresh local views whenever a read completes.
  useEffect(() => {
    if (state?.status === 'done') {
      setStore(loadStore())
      setCookie(getDemoCookie())
    }
  }, [state?.status, state?.data])

  const pushLog = useCallback((line) => setLog((l) => [...l.slice(-60), line]), [])

  const doWrite = async () => {
    if (!config) return
    setBusy(true)
    setWritten({})
    setLog([])
    try {
      const writer = mode === 'live' ? liveWrite : simWrite
      const result = await writer(config, (step, nextStore) => {
        setActive(step.key)
        setWritten((w) => ({ ...w, [step.key]: step.bit }))
        if (nextStore) setStore(nextStore)
        pushLog(
          mode === 'live'
            ? `GET https://${step.host}/api/hsts/${step.bit ? 'write' : 'clear'}  ${step.ok ? 'ok' : step.error}`
            : `GET https://${step.host}/api/hsts/${step.bit ? 'write' : 'clear'}  ← Strict-Transport-Security: ${step.sts ?? '(none)'}`,
        )
      })
      setLastWrite(result.allocated)
      setCookie(getDemoCookie())
      pushLog(`ID 0x${result.allocated.hex} written; demo cookie set.`)
    } catch (e) {
      pushLog(`error: ${e.message || e}`)
    } finally {
      setActive(null)
      setBusy(false)
    }
  }

  const clearCookies = () => {
    clearDemoCookie()
    setCookie(null)
    pushLog('document.cookie cleared (lab.hsts.demoCookie). HSTS store untouched.')
  }

  const wipeStore = () => {
    clearSimulatedStore()
    setStore({})
    setWritten({})
    pushLog('Simulated HSTS store wiped — equivalent to "Clear site settings / HSTS" in a real browser.')
  }

  const respawn = () => {
    if (!state?.data?.hex) return
    setDemoCookie(state.data.hex)
    setCookie(getDemoCookie())
    pushLog(`Cookie respawned from HSTS ID 0x${state.data.hex} — this is what a tracker does silently.`)
  }

  const changeMode = (m) => {
    setMode(m)
    setHstsMode(m)
    onUpdate?.(null)
  }

  const data = state?.data
  const slots = config ? slotsFor(config) : []
  const insecureLiveRead = mode === 'live' && location.protocol === 'https:'

  const toolbar = config && (
    <div className="flex rounded-md border border-line-strong p-0.5 text-xs">
      {['simulation', 'live'].map((m) => (
        <button
          key={m}
          type="button"
          disabled={m === 'live' ? !config.live.enabled : !config.simulation.enabled}
          onClick={() => changeMode(m)}
          className={`rounded px-2 py-1 font-medium capitalize disabled:opacity-40 ${mode === m ? 'bg-fg text-bg' : 'text-fg-2'}`}
          title={m === 'live' && !config.live.enabled ? 'Set LAB_HSTS_BASE_DOMAIN on the server to enable' : undefined}
        >
          {m}
        </button>
      ))}
    </div>
  )

  return (
    <ModuleCard
      id="hsts"
      state={state}
      onRun={onRun}
      flags={flags}
      breakdown={BREAKDOWNS.hsts}
      toolbar={toolbar}
      alwaysShowChildren
      emptyHint="1) Write an ID  2) Clear cookies  3) Run test to read it back from HSTS state."
    >
      {data && (
        <p className="text-sm text-fg-2">
          <span className="font-semibold text-fg">Result source: </span>
          {data.mode === 'live' ? (
            <span><SourceTag kind="server" /> live observation — your browser’s real HSTS memory, recorded by the server.</span>
          ) : (
            <span>
              <SourceTag kind="simulated" /> real server endpoints, with your browser’s HSTS memory modelled in JavaScript. This shows the mechanism; it is not evidence about your browser’s own defences.
            </span>
          )}
        </p>
      )}
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <HashLine label="Recovered ID (decoded in the page)" source={data.mode === 'live' ? 'browser' : 'simulated'} hash={data.hex ? `0x${data.hex}` : null} note={!data.complete ? `incomplete read — ${data.failedHosts.length} hostnames gave no answer` : data.marker === 1 ? 'marker hostname pinned' : 'marker not pinned — no ID stored'} />
          <HashLine label="Decoded independently by the server" source={data.mode === 'live' ? 'server' : 'simulated'} hash={data.server?.hex ? `0x${data.server.hex}` : null} note={data.server?.error ? `server check failed: ${data.server.error}` : data.serverVerified ? 'matches the page’s decode' : 'no complete ID on the server'} />
          <HashLine label="Demo cookie" source="browser" hash={data.cookie ? `0x${data.cookie}` : null} note={data.cookie ? 'still present' : 'cleared — ID survived anyway'} />
        </div>
      )}

      {/* Controls + visualizer render even before the first read, so users can write first. */}
      <div className="space-y-4">
        {configError && <div className="text-sm text-crit">Could not load the HSTS configuration from the server: {configError}</div>}
        {mode === 'simulation' && !storageOk && (
          <div role="alert" className="rounded-md border border-line bg-warn-soft px-3 py-2 text-sm text-fg">
            Browser storage is blocked, so the simulated HSTS memory cannot be saved. The simulation still runs within this page, but an ID will not survive a reload.
          </div>
        )}
        {insecureLiveRead && (
          <div className="rounded-md border border-line bg-warn-soft px-3 py-2 text-sm text-fg">
            This page is on https://. Browsers auto-upgrade mixed-content images, which forces every <code>http://</code> probe to read 1. Open the lab over <code>http://</code> for the live read phase.
          </div>
        )}

        <Section
          title={mode === 'simulation' ? 'Bit hostnames — simulated HSTS memory' : `Bit hostnames — *.${config?.live.base_domain ?? ''}`}
          source={mode === 'simulation' ? 'simulated' : 'server'}
          right={
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn-secondary" disabled={busy || !config} onClick={doWrite}>
                Write new ID
              </button>
              <button type="button" className="btn-secondary" onClick={clearCookies}>
                Clear cookies
              </button>
              {mode === 'simulation' && (
                <button type="button" className="btn-secondary" onClick={wipeStore}>
                  Wipe HSTS store
                </button>
              )}
              {data?.hex && !cookie && (
                <button type="button" className="btn-secondary" onClick={respawn}>
                  Respawn cookie
                </button>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9 lg:grid-cols-13">
            {slots.map((slot) => (
              <BitCell
                key={slot.key}
                slot={slot}
                mode={mode}
                active={active === slot.key}
                pinned={config ? isKnownHstsHost(store, `${slot.label}.${config.simulation.domain}`) : false}
                written={written[slot.key]}
                read={data?.mode === mode ? data.observed?.[slot.key] : undefined}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1"><Lock className="size-3" /> pinned → request upgraded to https → bit 1</span>
            <span className="flex items-center gap-1"><LockOpen className="size-3" /> no policy → stays http → bit 0</span>
            {lastWrite && <span>last written: <Badge>0x{lastWrite.hex}</Badge></span>}
            <span>demo cookie: <Badge tone={cookie ? 'indigo' : 'slate'}>{cookie ? `0x${cookie}` : 'none'}</Badge></span>
          </div>
        </Section>

        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Read mechanism">
            <ol className="space-y-1.5 font-mono text-[12px] text-fg-2">
              <li>1. page loads <span className="text-muted">http://b07.{mode === 'live' ? config?.live.base_domain : config?.simulation.domain}/api/hsts/read</span></li>
              <li>2. browser checks its HSTS store for <span className="text-muted">b07.…</span></li>
              <li>3a. known host → <Badge tone="indigo">307 Internal Redirect</Badge> → https → server answers 2×1 px</li>
              <li>3b. unknown host → plain http → server answers 1×1 px</li>
              <li>4. page reads <span className="text-muted">img.naturalWidth</span> → bit</li>
            </ol>
            {mode === 'simulation' && (
              <p className="mt-3 text-xs text-muted">
                Simulation: real requests to the real endpoints; the browser&apos;s HSTS store (RFC 6797 parsing and host matching) is modelled in JS and the chosen scheme is sent as <code>X-Lab-Simulated-Scheme</code>.
              </p>
            )}
          </Section>
          <Section title="Request log" source={mode === 'simulation' ? 'simulated' : 'browser'} right={<span className="font-mono text-[11px] text-muted">{log.length} lines</span>}>
            <pre className="h-40 overflow-auto rounded bg-surface-2 p-2.5 font-mono text-[11px] leading-relaxed text-fg-2">
              {log.length ? log.join('\n') : '// write an ID to see the HSTS headers being planted'}
            </pre>
          </Section>
        </div>
      </div>
    </ModuleCard>
  )
}
