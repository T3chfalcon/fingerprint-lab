import { useState } from 'react'
import { apiPost, apiUrl } from '../lib/api'
import { EXCLUDED } from '../lib/fingerprint'
import { fmtTime } from '../lib/format'
import { SourceTag } from './ui'

const STEPS = [
  'Run the Canvas, WebGL and Audio experiment and the Hardware experiment.',
  'Tick the consent box and send the hashes. This stores a baseline on the lab’s server for one hour.',
  'Change something a privacy-conscious user would: clear cookies and site data, open a private window, or quit and restart the browser.',
  'Come back, run the same two experiments again, and send again. The result below then shows whether the server recognised you, and which signals matched or changed.',
]

function minutesAgo(seconds) {
  if (seconds < 60) return `${seconds} s ago`
  return `${Math.round(seconds / 60)} min ago`
}

function Comparison({ result, labels }) {
  const c = result.comparison
  if (!c) {
    return <p className="mt-2 text-fg-2">No stored fingerprint shares any signal with this one.</p>
  }
  const name = (k) => labels[k] || k
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div>
        <div className="label mb-1">Matched ({c.matching.length})</div>
        <ul className="space-y-0.5 text-sm text-fg">
          {c.matching.map((k) => (
            <li key={k}>{name(k)}</li>
          ))}
        </ul>
      </div>
      <div>
        <div className="label mb-1">Changed ({c.differing.length + c.only_now.length + c.only_before.length})</div>
        <ul className="space-y-0.5 text-sm text-fg">
          {c.differing.map((k) => (
            <li key={k}>{name(k)}</li>
          ))}
          {c.only_now.map((k) => (
            <li key={k}>{name(k)} <span className="text-muted">(new this time)</span></li>
          ))}
          {c.only_before.map((k) => (
            <li key={k}>{name(k)} <span className="text-muted">(missing this time)</span></li>
          ))}
          {!c.differing.length && !c.only_now.length && !c.only_before.length && <li className="text-muted">none</li>}
        </ul>
      </div>
    </div>
  )
}

/**
 * Opt-in, consent-based cookieless re-identification experiment.
 * Nothing is sent until the user ticks the box AND presses the button, every time.
 */
export function ReidentificationPanel({ correlation, result, onResult }) {
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [forgotten, setForgotten] = useState(null)
  const [showPayload, setShowPayload] = useState(false)

  const payload = correlation ? { fingerprint: correlation.fingerprint, components: correlation.components } : null
  const labels = Object.fromEntries((correlation?.included || []).map((i) => [i.key, i.label]))

  const send = async () => {
    if (!consent || !payload) return
    setBusy(true)
    setError(null)
    setForgotten(null)
    try {
      onResult(await apiPost('/api/beacon', payload))
    } catch (e) {
      setError(String(e.message || e))
    } finally {
      setBusy(false)
    }
  }

  const forget = async () => {
    if (!payload) return
    try {
      const res = await fetch(apiUrl(`/api/beacon/${payload.fingerprint}`), { method: 'DELETE', cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      setForgotten(body.deleted ? 'Deleted. The server no longer holds this fingerprint.' : 'Nothing was stored for this fingerprint (it may have expired).')
      onResult(null)
    } catch (e) {
      setForgotten(`Could not delete: ${e.message || e}`)
    }
  }

  const c = result?.comparison
  const verdict = !result
    ? null
    : result.seen_before
      ? { tone: 'text-crit', text: `Recognised. This exact fingerprint was stored ${minutesAgo(c.seen_seconds_ago)}, without any cookie.` }
      : c && c.matching.length
        ? {
            tone: 'text-warn',
            text: `Not an exact match, but a stored fingerprint shares ${c.matching.length} of ${c.matching.length + c.differing.length + c.only_now.length} signals (stored ${minutesAgo(c.seen_seconds_ago)}).`,
          }
        : { tone: 'text-fg', text: 'Not recognised. No stored fingerprint matches this one.' }

  return (
    <section className="panel p-5" aria-labelledby="reid-title" id="reidentification">
      <h2 id="reid-title" className="text-base font-semibold text-fg">
        Cookieless re-identification experiment
      </h2>
      <div className="prose-lab mt-2 text-sm">
        <p>
          Trackers recognise returning browsers without cookies by comparing fingerprints with ones they stored earlier. When the fingerprint has changed a little, they look for the closest stored one. This experiment does both with the lab’s own server, so you can see whether a reset actually makes your browser unrecognisable.
        </p>
        <p>
          <span className="font-semibold text-fg">What is sent:</span> only SHA-256 hashes of the signals listed below, plus one combined hash. Hashing is not anonymisation: the same browser produces the same hashes, which is exactly what makes it recognisable.{' '}
          <span className="font-semibold text-fg">Retention:</span> server memory only, deleted one hour after your last check, on restart, or when you press “Delete my stored hashes”. Never written to disk.
        </p>
      </div>

      <ol className="mt-3 max-w-[68ch] list-decimal space-y-1 pl-5 text-sm text-fg-2">
        {STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>

      {!correlation ? (
        <p className="mt-4 text-sm text-muted">Waiting for the Canvas, WebGL and Audio experiment and the Hardware experiment. The combined hash is computed in your browser; nothing is sent until you choose to.</p>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1.5 text-sm font-semibold text-fg">Included (should not change between visits)</h3>
              <ul className="space-y-1 text-sm text-fg-2">
                {correlation.included.map((i) => (
                  <li key={i.key}>
                    {i.label}
                    {i.note && <span className="block text-xs text-muted">{i.note}</span>}
                  </li>
                ))}
                {correlation.skipped.map(([label, why]) => (
                  <li key={label} className="text-muted">
                    {label}: left out because it was {why}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1.5 text-sm font-semibold text-fg">Excluded (change for ordinary reasons)</h3>
              <ul className="space-y-1 text-sm text-fg-2">
                {EXCLUDED.map(([label, why]) => (
                  <li key={label}>
                    {label}
                    <span className="block text-xs text-muted">{why}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="label">Combined hash</span>
            <SourceTag kind="browser" />
            <span className="mono text-fg">{correlation.fingerprint.slice(0, 32)}…</span>
            <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setShowPayload((s) => !s)} aria-expanded={showPayload}>
              {showPayload ? 'Hide' : 'Show'} exact payload
            </button>
          </div>
          {showPayload && <pre className="max-h-56 overflow-auto rounded-md bg-surface-2 p-3 font-mono text-[11.5px] text-fg-2">{JSON.stringify(payload, null, 2)}</pre>}
          <label className="flex items-start gap-2 text-sm text-fg-2">
            <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I understand these hashes identify this browser and agree to send them to this lab’s server for this experiment.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!consent || busy} onClick={send}>
              {busy ? 'Checking…' : 'Send hashes and check'}
            </button>
            <button type="button" className="btn-secondary" onClick={forget}>
              Delete my stored hashes
            </button>
          </div>
          {error && <p className="text-sm text-crit">Check failed: {error}</p>}
          {forgotten && <p className="text-sm text-fg-2">{forgotten}</p>}

          {result && (
            <div className="rounded-md border border-line bg-surface-2 p-4 text-sm">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <SourceTag kind="server" />
                <span className="text-xs text-muted">compared with fingerprints held by this server</span>
              </div>
              <p className={`font-semibold ${verdict.tone}`}>{verdict.text}</p>
              <Comparison result={result} labels={labels} />
              <p className="mt-3 text-xs text-muted">
                First seen {fmtTime(result.first_seen)} · {result.known_profiles} fingerprint(s) currently held. A partial match may be another visitor with similar hardware: a shared signal is linkable only if few others share it. This is evidence about this server only, not about the whole internet.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
