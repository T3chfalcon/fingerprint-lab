/**
 * Small, dependency-free statistics used to report uncertainty honestly.
 */

/** z for a two-sided 95% confidence level. */
export const Z95 = 1.959964

/**
 * Wilson score interval for a binomial proportion (k successes out of n).
 * Behaves well for small n and for proportions near 0 or 1, unlike the
 * textbook "p ± 1.96·sqrt(p(1-p)/n)" interval.
 */
export function wilsonInterval(k, n, z = Z95) {
  if (!n) return null
  const p = k / n
  const z2 = z * z
  const denom = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) }
}

function logChoose(n, k) {
  let s = 0
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i)
  return s
}

/**
 * One-sided exact binomial test against guessing (p = 0.5):
 * the probability of getting k or more correct out of n by pure chance.
 */
export function pValueVsChance(k, n) {
  if (!n) return null
  let total = 0
  for (let i = k; i <= n; i++) total += Math.exp(logChoose(n, i) - n * Math.LN2)
  return Math.min(1, total)
}

export function quantile(values, q) {
  if (!values.length) return NaN
  const s = [...values].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

/** Fisher–Yates shuffle using crypto randomness. */
export function shuffle(items) {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
