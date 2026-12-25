import { apiUrl } from '../api'
import { randomToken } from '../crypto'
import { mean, median, stddev } from '../format'
import { pValueVsChance, quantile, shuffle, wilsonInterval } from '../stats'

export const DEFAULT_TRIALS = 8
export const DEFAULT_PROBES = 20
export const ASSET_KB = 256

/**
 * Measure the effective resolution of performance.now(). Browsers clamp it
 * (and sometimes add jitter) to blunt timing side channels; the smallest
 * observable step reveals the policy in force.
 */
export function measureTimerResolution({ maxSamples = 400, budgetMs = 250 } = {}) {
  const deltas = []
  const start = performance.now()
  let last = start
  let spins = 0
  while (deltas.length < maxSamples && spins < 5e7) {
    spins++
    const now = performance.now()
    if (now !== last) {
      deltas.push(now - last)
      last = now
      if (now - start > budgetMs) break
    }
  }
  if (!deltas.length) {
    return { samples: 0, error: 'performance.now() never changed during the measurement window, so its resolution could not be measured' }
  }
  const min = Math.min(...deltas)
  // With pure clamping every delta is an exact multiple of the step; jitter breaks that.
  const jitter = deltas.length > 10 && deltas.some((d) => Math.abs(d / min - Math.round(d / min)) > 0.05)
  return {
    samples: deltas.length,
    minStepMs: min,
    medianStepMs: median(deltas),
    distinctSteps: new Set(deltas.map((d) => +d.toFixed(6))).size,
    jitterDetected: jitter,
    crossOriginIsolated: !!window.crossOriginIsolated,
    histogram: histogram(deltas, 16),
  }
}

function histogram(values, buckets) {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const width = (hi - lo) / buckets || 1
  const counts = Array.from({ length: buckets }, (_, i) => ({ from: lo + i * width, count: 0 }))
  for (const v of values) counts[Math.min(buckets - 1, Math.floor((v - lo) / width))].count++
  return counts
}

function resourceEntry(url) {
  if (typeof performance.getEntriesByName !== 'function') return null
  const list = performance.getEntriesByName(new URL(url, location.href).href, 'resource')
  return list[list.length - 1] || null
}

/** Connection phases from Resource Timing. A phase is null when the browser hides its timestamps. */
function phases(e) {
  if (!e) return null
  const span = (a, b) => (a > 0 && b > 0 ? Math.max(0, b - a) : null)
  return {
    dns: span(e.domainLookupStart, e.domainLookupEnd),
    connect: span(e.connectStart, e.connectEnd),
    tls: e.secureConnectionStart > 0 ? span(e.secureConnectionStart, e.connectEnd) : null,
    ttfb: span(e.requestStart, e.responseStart),
    download: span(e.responseStart, e.responseEnd),
    total: e.duration,
    transferSize: typeof e.transferSize === 'number' ? e.transferSize : null,
  }
}

async function timedFetch(url) {
  const t0 = performance.now()
  const res = await fetch(url)
  if (!res.ok && res.status !== 304) throw new Error(`Test file request failed: HTTP ${res.status}`)
  await res.arrayBuffer()
  const ms = performance.now() - t0
  // Resource Timing entries are queued asynchronously; yield once so ours lands.
  await new Promise((r) => setTimeout(r, 0))
  const entry = resourceEntry(url)
  return {
    ms,
    phases: phases(entry),
    // transferSize === 0 with a non-empty body = served from cache. null = not observable.
    cacheOracle: entry && typeof entry.transferSize === 'number' && entry.decodedBodySize > 0 ? entry.transferSize === 0 : null,
  }
}

const assetUrl = (token, kb) => apiUrl(`/api/timing/asset/${token}?kb=${kb}`)

function summarize(values) {
  return { n: values.length, median: median(values), mean: mean(values), sd: stddev(values), q1: quantile(values, 0.25), q3: quantile(values, 0.75) }
}

/** Accuracy with a 95% interval and an exact test against coin-flipping. */
export function scoreGuesses(rows, key) {
  const scored = rows.filter((r) => r[key] !== null && r[key] !== undefined)
  const n = scored.length
  const correct = scored.filter((r) => r[key] === r.visited).length
  if (!n) return { n: 0, correct: 0, accuracy: null, ci: null, pValue: null }
  return { n, correct, accuracy: correct / n, ci: wilsonInterval(correct, n), pValue: pValueVsChance(correct, n) }
}

/**
 * 0. Warm-up: one request so connection setup does not inflate the first timing.
 * 1. Calibration: for N fresh files, time the uncached then the cached fetch.
 * 2. Blind test: exactly half of K new files are secretly fetched first; then every
 *    file is classified as visited/unvisited purely from its fetch latency.
 */
export async function runCacheProbe({ trials = DEFAULT_TRIALS, probes = DEFAULT_PROBES, kb = ASSET_KB } = {}) {
  performance.clearResourceTimings?.()
  performance.setResourceTimingBufferSize?.(1000)

  const warmup = await timedFetch(assetUrl(randomToken(8), kb))

  const calibration = []
  for (let i = 0; i < trials; i++) {
    const token = randomToken(8)
    const cold = await timedFetch(assetUrl(token, kb))
    const warm = await timedFetch(assetUrl(token, kb))
    calibration.push({ token, cold, warm })
  }
  const coldMs = calibration.map((c) => c.cold.ms)
  const warmMs = calibration.map((c) => c.warm.ms)
  const threshold = (median(coldMs) + median(warmMs)) / 2

  const half = Math.floor(probes / 2)
  const secret = shuffle(Array.from({ length: probes }, (_, i) => ({ token: randomToken(8), visited: i < half })))
  for (const s of secret) if (s.visited) await timedFetch(assetUrl(s.token, kb))
  const attack = []
  for (const s of secret) {
    const r = await timedFetch(assetUrl(s.token, kb))
    attack.push({ ...s, ms: r.ms, guess: r.ms < threshold, oracle: r.cacheOracle })
  }

  return {
    kb,
    warmup: { ms: warmup.ms, phases: warmup.phases },
    calibration,
    stats: {
      cold: summarize(coldMs),
      warm: summarize(warmMs),
      threshold,
      separation: median(coldMs) / Math.max(median(warmMs), 1e-3),
    },
    attack,
    timingScore: scoreGuesses(attack, 'guess'),
    oracleScore: scoreGuesses(attack, 'oracle'),
  }
}

export async function probeTiming(opts) {
  const timer = measureTimerResolution()
  const cache = await runCacheProbe(opts)
  return { timer, cache }
}
