import { apiGet, apiPost } from '../api'
import { randomToken } from '../crypto'
import { harvestIce } from './webrtc'

async function dnsProbe() {
  const cfg = await apiGet('/api/network/dns/config')
  if (!cfg.enabled) return { enabled: false }
  // DNS labels are case-insensitive; keep the nonce lowercase alphanumeric.
  const nonce = randomToken(10)
  const host = `${nonce}.${cfg.zone}`
  // Any subresource load forces a lookup through the OS / browser resolver.
  await new Promise((resolve) => {
    const img = new Image()
    const done = () => resolve()
    img.onload = done
    img.onerror = done
    setTimeout(done, 3000)
    img.src = `https://${host}/favicon.ico?${nonce}`
  })
  for (let attempt = 0; attempt < 8; attempt++) {
    const log = await apiGet(`/api/network/dns/${nonce}`)
    if (log.queries.length) return { enabled: true, zone: cfg.zone, host, queries: log.queries }
    await new Promise((r) => setTimeout(r, 500))
  }
  return { enabled: true, zone: cfg.zone, host, queries: [] }
}

export async function probeNetwork() {
  const [webrtc, dns] = await Promise.all([
    harvestIce().catch((e) => ({ supported: true, error: String(e?.message || e), candidates: [], allIps: [], publicIps: [], localIps: [] })),
    dnsProbe().catch((e) => ({ enabled: false, error: String(e?.message || e) })),
  ])
  const intl = Intl.DateTimeFormat().resolvedOptions()
  const uad = navigator.userAgentData
  const report = {
    user_agent: navigator.userAgent,
    language: navigator.language || null,
    languages: navigator.languages ? [...navigator.languages].slice(0, 32) : [],
    timezone: intl.timeZone || null,
    timezone_offset_minutes: new Date().getTimezoneOffset(),
    platform: navigator.platform || null,
    ua_data: uad
      ? { brands: (uad.brands || []).map((b) => ({ brand: b.brand, version: b.version })), mobile: uad.mobile, platform: uad.platform || null }
      : null,
    webrtc_ips: (webrtc.allIps || []).slice(0, 64),
  }
  const analysis = await apiPost('/api/network/analyze', report)
  return { webrtc, dns, report, server: analysis.server_view, flags: analysis.flags }
}
