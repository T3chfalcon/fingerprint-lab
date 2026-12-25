import { useState } from 'react'
import { ModuleCard } from '../components/ModuleCard'
import { Badge, HashLine, KVTable, Section, SourceTag } from '../components/ui'
import { unavailable } from '../lib/availability'
import { BREAKDOWNS } from '../content/breakdowns'
import { fmtMs, fmtValue } from '../lib/format'
import { DEFAULT_STUN, getStunEnabled, getStunUrl, setStunEnabled, setStunUrl } from '../lib/probes/webrtc'

const SCOPE_TONE = { public: 'crit', private: 'warn', cgnat: 'warn', 'link-local': 'warn', mdns: 'ok', loopback: 'neutral' }
const CANDIDATE_TYPES = { host: 'host (local interface)', srflx: 'server-reflexive (public, via STUN)', prflx: 'peer-reflexive', relay: 'relay (TURN)' }

function Comparison({ d }) {
  const s = d.server
  const r = d.report
  const rows = [
    ['User-Agent', s.user_agent, r.user_agent],
    ['Language', s.accept_language_raw, (r.languages || []).join(', ')],
    ['Platform', s.client_hints['sec-ch-ua-platform'] || s.user_agent_os, r.ua_data?.platform || r.platform],
    ['Browser brands', (s.sec_ch_ua_brands || []).map((b) => `${b.brand} ${b.version}`).join(', ') || 'not sent', (r.ua_data?.brands || []).map((b) => `${b.brand} ${b.version}`).join(', ') || 'not reported'],
    ['Timezone', s.geo?.time_zone ? `${s.geo.time_zone} (inferred from IP via GeoIP)` : 'not available — no GeoIP database configured', `${r.timezone} (UTC${-r.timezone_offset_minutes >= 0 ? '+' : ''}${-r.timezone_offset_minutes / 60} h)`],
    ['IP address', `${s.client_ip} (${s.client_ip_scope})`, (r.webrtc_ips || []).join(', ') || 'none found by WebRTC'],
  ]
  return (
    <div className="divide-y divide-line">
      <div className="hidden grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] gap-4 pb-2 md:grid">
        <span />
        <span className="flex items-center gap-2 text-xs font-medium text-muted">What the server received <SourceTag kind="server" /></span>
        <span className="flex items-center gap-2 text-xs font-medium text-muted">What JavaScript reports <SourceTag kind="browser" /></span>
      </div>
      {rows.map(([k, a, b]) => (
        <div key={k} className="grid grid-cols-1 gap-x-4 gap-y-1 py-2 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="text-sm font-medium text-fg">{k}</div>
          <div className="min-w-0">
            <span className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted md:hidden">Server received <SourceTag kind="server" /></span>
            <span className="mono text-fg-2">{fmtValue(a)}</span>
          </div>
          <div className="min-w-0">
            <span className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted md:hidden">JavaScript reports <SourceTag kind="browser" /></span>
            <span className="mono text-fg-2">{fmtValue(b)}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export function NetworkModule({ state, onRun, flags }) {
  const [stun, setStun] = useState(() => getStunUrl())
  const [stunOn, setStunOn] = useState(() => getStunEnabled())
  const [showHeaders, setShowHeaders] = useState(false)
  const d = state?.data

  return (
    <ModuleCard
      id="network"
      state={state}
      onRun={onRun}
      flags={flags}
      breakdown={BREAKDOWNS.network}
      introExtra={
        <div className="panel max-w-3xl p-4">
          <h2 className="text-sm font-semibold text-fg">Optional: STUN request (external)</h2>
          <p className="mt-1 text-sm text-fg-2">
            Without STUN, the experiment only lists the addresses your browser knows locally and nothing leaves for a third party. With STUN, your browser sends one small request to the server below, and that server (and anyone who can watch it) learns your public IP address.
          </p>
          <label className="mt-3 flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              className="accent-[var(--accent)]"
              checked={stunOn}
              onChange={(e) => {
                setStunOn(e.target.checked)
                setStunEnabled(e.target.checked)
              }}
            />
            Include the STUN request
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <label htmlFor="stun-url">STUN server</label>
            <input
              id="stun-url"
              className="input w-72"
              value={stun}
              disabled={!stunOn}
              onChange={(e) => {
                setStun(e.target.value)
                setStunUrl(e.target.value.trim())
              }}
            />
            {stun !== DEFAULT_STUN && (
              <button type="button" className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => { setStun(DEFAULT_STUN); setStunUrl(DEFAULT_STUN) }}>
                Reset to default
              </button>
            )}
          </div>
        </div>
      }
    >
      {d && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <HashLine label="IP address seen by the server" source="server" hash={d.server.client_ip} note={d.server.client_ip_scope} />
            <HashLine
              label="Public IP found by WebRTC"
              source="browser"
              hash={d.webrtc.publicIps?.join(', ') || null}
              note={d.webrtc.supported === false ? 'WebRTC unavailable' : d.webrtc.stunUrl ? `via ${d.webrtc.stunUrl}` : 'not measured — STUN request switched off'}
            />
            <HashLine label="Header-order hash" source="server" hash={d.server.header_order_hash} note={`${d.server.header_order.length} headers, in the order received`} />
          </div>

          <Section title="Do the network and the browser tell the same story?">
            <Comparison d={d} />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section
              title="WebRTC ICE candidates"
              source="browser"
              right={d.webrtc.supported === false ? <Badge>unavailable</Badge> : <Badge>{d.webrtc.candidates.length} found · {fmtMs(d.webrtc.durationMs ?? 0, 0)}</Badge>}
            >
              {d.webrtc.supported === false ? (
                <p className="text-sm text-fg-2">{d.webrtc.reason}</p>
              ) : d.webrtc.error ? (
                <p className="text-sm text-crit">{d.webrtc.error}</p>
              ) : d.webrtc.candidates.length ? (
                <ul className="divide-y divide-line text-sm">
                  {d.webrtc.candidates.map((c, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5" title={c.raw}>
                      <Badge tone={SCOPE_TONE[c.scope] || 'neutral'}>{c.scope}</Badge>
                      <span className="text-xs text-muted">{CANDIDATE_TYPES[c.type] || c.type} · {c.protocol}</span>
                      <span className="mono min-w-0 basis-full text-fg sm:basis-auto">
                        {c.address}:{c.port}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No candidates were gathered. WebRTC may be restricted to proxied connections only.</p>
              )}
            </Section>

            <Section title="DNS resolver and EDNS Client Subnet" source="server">
              {d.dns?.error ? (
                <p className="text-sm text-crit">{d.dns.error}</p>
              ) : !d.dns?.enabled ? (
                <p className="text-sm text-fg-2">
                  Not configured on this server. The operator must set <code>LAB_DNS_ZONE</code> and delegate that zone to this server’s DNS port. Then the lab can see which resolver looks up names for you, and whether it passes on part of your IP address (EDNS Client Subnet, RFC 7871).
                </p>
              ) : d.dns.queries.length ? (
                <KVTable
                  rows={d.dns.queries.flatMap((q, i) => [
                    [`#${i + 1} resolver`, `${q.resolver_ip}:${q.resolver_port}`],
                    [`#${i + 1} query`, `${q.qtype} ${q.qname}`],
                    [`#${i + 1} client subnet`, q.ecs?.subnet ? `${q.ecs.subnet} (scope /${q.ecs.scope_prefix})` : 'not sent'],
                  ])}
                />
              ) : (
                <p className="text-sm text-fg-2">
                  No lookup reached the lab’s DNS server for <span className="mono">{d.dns.host}</span> within 4 seconds. The name may have been blocked, or answered by a resolver that does not follow the delegation.
                </p>
              )}
            </Section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Connection as seen by the server" source="server">
              <KVTable
                rows={[
                  ['Transport', `${d.server.transport_scheme} · HTTP/${d.server.http_version}`],
                  ['X-Forwarded-For', d.server.x_forwarded_for_chain.length ? d.server.x_forwarded_for_chain : 'not present'],
                  ['Do Not Track', d.server.privacy_signals.dnt ?? 'not sent'],
                  ['Global Privacy Control', d.server.privacy_signals.sec_gpc ?? 'not sent'],
                  ['Fetch metadata', Object.entries(d.server.fetch_metadata).map(([k, v]) => `${k.replace('sec-fetch-', '')}=${v}`)],
                  ['TLS fingerprint (JA3)', d.server.tls.ja3 || unavailable('not forwarded by a TLS proxy (optional integration)')],
                  ['TLS fingerprint (JA4)', d.server.tls.ja4 || unavailable('not forwarded by a TLS proxy (optional integration)')],
                ]}
              />
              {!d.server.tls.available && <p className="mt-2 text-xs text-muted">{d.server.tls.hook}</p>}
            </Section>
            <Section
              title="Client Hints received"
              source="server"
              right={
                <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setShowHeaders((s) => !s)} aria-expanded={showHeaders}>
                  {showHeaders ? 'Hide' : 'Show'} all headers
                </button>
              }
            >
              {Object.keys(d.server.client_hints).length ? (
                <KVTable rows={Object.entries(d.server.client_hints).map(([k, v]) => [k, v])} />
              ) : (
                <p className="text-sm text-muted">None. Only Chromium-based browsers send User-Agent Client Hints.</p>
              )}
              {showHeaders && (
                <div className="mt-3 border-t border-line pt-3">
                  <div className="label mb-1">All headers, in the order received</div>
                  <KVTable rows={d.server.headers.map((h, i) => [`${String(i + 1).padStart(2, '0')} ${h.name}`, h.value])} />
                </div>
              )}
            </Section>
          </div>
        </>
      )}
    </ModuleCard>
  )
}
