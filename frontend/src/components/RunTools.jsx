import { useEffect, useRef, useState } from 'react'
import { DEFENCE_BY_ID } from '../content/defences'
import { EXPERIMENTS, EXPERIMENT_IDS } from '../content/experiments'
import { collectEnvironment, describeEnvironment } from '../lib/environment'
import { download, fileName, fmtDate } from '../lib/runFiles'
import { LIMITS, ROLES, buildRun, parseFile } from '../lib/runs'

/**
 * @param {string|null} defenceId  the Defence Lab protection being tested, or null (Browser Comparison)
 * @param {string} [initialRole]   role preselected when no Defence Lab logic applies
 */
export function SaveForm({ defenceId = null, initialRole, results, derived, correlation, scores, saved, runAll, runningAll }) {
  const done = EXPERIMENT_IDS.filter((id) => results[id]?.status === 'done')
  const running = EXPERIMENT_IDS.some((id) => results[id]?.status === 'running')
  const defaultRole = initialRole || (saved.runs.some((r) => r.role === 'before' && r.defenceId === defenceId) ? 'after' : 'before')
  const [role, setRole] = useState(null)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [deviceLabel, setDeviceLabel] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [env, setEnv] = useState(null)
  useEffect(() => {
    let live = true
    collectEnvironment()
      .then((e) => live && setEnv(e))
      .catch((e) => live && setError(`Could not read the browser’s self-report: ${e.message || e}`))
    return () => {
      live = false
    }
  }, [])
  const envDesc = env ? describeEnvironment(env) : null
  const effectiveRole = role || defaultRole
  const defaultName = `${defenceId ? DEFENCE_BY_ID[defenceId].name : envDesc?.label || 'This browser'} — ${ROLES[effectiveRole]}`

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const run = await buildRun({ name: name || defaultName, role: effectiveRole, defenceId, note, deviceLabel, environment: env || undefined, results, derived, correlation, scores })
      saved.add(run)
      setName('')
      setNote('')
      setRole(null)
    } catch (e) {
      setError(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-fg-2">
          Current results: <span className="font-medium text-fg">{done.length} of {EXPERIMENT_IDS.length} experiments complete</span>
          {done.length > 0 && <span className="text-muted"> ({done.map((id) => EXPERIMENTS[id].short).join(', ')})</span>}
        </span>
        <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={runAll} disabled={runningAll || running}>
          {runningAll ? 'Running…' : 'Run all experiments'}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <label className="text-sm text-fg-2">
          <span className="label mb-1 block">Role</span>
          <select className="input w-full" value={effectiveRole} onChange={(e) => setRole(e.target.value)}>
            {Object.entries(ROLES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-fg-2">
          <span className="label mb-1 block">Name</span>
          <input className="input w-full" value={name} placeholder={defaultName} maxLength={LIMITS.maxName} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <label className="text-sm text-fg-2">
          <span className="label mb-1 block">Device (optional)</span>
          <input className="input w-full" value={deviceLabel} placeholder="e.g. work laptop" maxLength={LIMITS.maxName} onChange={(e) => setDeviceLabel(e.target.value)} />
        </label>
        <div className="text-sm text-fg-2">
          <span className="label mb-1 block">This browser reports itself as</span>
          {envDesc ? (
            <span>
              <span className="font-medium text-fg">{envDesc.label}</span>
              {envDesc.os && ` on ${envDesc.os}`}
              {envDesc.automated && ' (automated or headless)'}
              <span className="block text-xs text-muted">{envDesc.basis.join('. ')}.</span>
            </span>
          ) : (
            <span className="text-muted">reading…</span>
          )}
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted">Use the same device name for runs from the same computer or phone. It is the most reliable way for the comparison to tell different browsers from different devices.</p>
      <label className="block text-sm text-fg-2">
        <span className="label mb-1 block">Note (optional): exact setting changed, extensions installed</span>
        <textarea className="input w-full" rows={2} value={note} maxLength={LIMITS.maxText} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="max-w-[72ch] text-xs text-muted">
        Saving stores this run in this browser’s local storage only. Nothing is sent to the lab’s server. The run contains the browser’s self-report (User-Agent, Client Hints brands, whether it says it is Brave or automated), the device name you typed, the signal values shown on the experiment pages (such as User-Agent, timezone, screen size and fonts count), the findings, and hashes of the stable-signal fingerprint. IP addresses and the HSTS identifier are stored only as SHA-256 hashes. A hash of an IPv4 address can be reversed by trying all addresses, so treat exported files as personal data. Delete runs at any time below.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={!done.length || busy || running || runningAll}>
          {busy ? 'Saving…' : `Save as “${ROLES[effectiveRole]}”`}
        </button>
        {!done.length && <span className="text-sm text-muted">Run at least one experiment first.</span>}
        {running && <span className="text-sm text-muted">Wait for the running experiment to finish.</span>}
      </div>
      {error && <p className="text-sm text-crit">Could not save: {error}</p>}
    </div>
  )
}

export function SavedRuns({ saved }) {
  const fileRef = useRef(null)
  const [importMsg, setImportMsg] = useState(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const runs = [...saved.runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > LIMITS.maxFileBytes) throw new Error(`The file is larger than ${LIMITS.maxFileBytes / 1024 / 1024} MB`)
      const { runs: incoming, errors } = parseFile(await file.text())
      saved.importRuns(incoming)
      setImportMsg({ ok: true, errors })
    } catch (err) {
      setImportMsg({ ok: false, errors: [String(err?.message || err)] })
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={() => fileRef.current?.click()}>
          Import from file
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} data-testid="import-input" />
        <button type="button" className="btn-secondary px-3 py-1 text-sm" disabled={!runs.length} onClick={() => download(saved.runs, fileName('runs'))}>
          Export all to file
        </button>
        {confirmClear ? (
          <>
            <span className="text-sm text-fg-2">Delete all {runs.length} runs from this browser? Exported files are not affected.</span>
            <button
              type="button"
              className="btn-secondary px-3 py-1 text-sm text-crit"
              onClick={() => {
                saved.clear()
                setConfirmClear(false)
              }}
            >
              Yes, delete all
            </button>
            <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn-ghost px-2 py-1 text-sm" disabled={!runs.length} onClick={() => setConfirmClear(true)}>
            Delete all
          </button>
        )}
      </div>

      <p className={`text-xs ${saved.available ? 'text-muted' : 'text-warn'}`}>
        {saved.available ? `Stored in this browser’s local storage (at most ${LIMITS.maxRuns} runs).` : 'Browser storage is unavailable: runs are kept in memory until this tab is closed.'}
      </p>
      {saved.error && <p className="text-sm text-warn">{saved.error}</p>}
      {saved.message && <p className="text-sm text-fg-2" role="status">{saved.message}</p>}
      {importMsg && (
        <div className={`text-sm ${importMsg.ok ? 'text-fg-2' : 'text-crit'}`}>
          {!importMsg.ok && 'Import failed: '}
          {importMsg.errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}

      {runs.length ? (
        <div className="panel divide-y divide-line">
          {runs.map((r) => {
            const env = describeEnvironment(r.environment, r.signals.find((s) => s.id === 'userAgent')?.value)
            return (
              <div key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-fg">{r.name}</span>
                  <span className="block text-xs text-muted">
                    {ROLES[r.role]} · {fmtDate(r.createdAt)} · {env.label}{env.os ? ` on ${env.os}` : ''}{r.deviceLabel ? ` · ${r.deviceLabel}` : ''} · {r.experiments.length} experiment(s){r.imported ? ' · imported' : ''}
                  </span>
                  {r.note && <span className="block text-xs text-fg-2">{r.note}</span>}
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => download([r], fileName('run'))}>
                    Export
                  </button>
                  <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => saved.remove(r.id)} aria-label={`Delete ${r.name}`}>
                    Delete
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-muted">No saved runs yet.</p>
      )}
    </div>
  )
}

export function RunSelect({ label, runs, value, onChange, optional }) {
  return (
    <label className="text-sm text-fg-2">
      <span className="label mb-1 block">{label}</span>
      <select className="input w-full" value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
        {optional ? <option value="">None</option> : <option value="">Choose a run…</option>}
        {runs.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name} ({fmtDate(r.createdAt)})
          </option>
        ))}
      </select>
    </label>
  )
}


export function Step({ n, title, children }) {
  return (
    <section aria-labelledby={`step-${n}`} className="space-y-3">
      <h2 id={`step-${n}`} className="text-base font-semibold text-fg">
        <span className="mr-2 font-mono text-sm text-muted">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

