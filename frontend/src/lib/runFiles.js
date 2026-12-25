/** Small helpers for saved-run files and lists, shared by the Defence Lab and Browser Comparison pages. */
import { exportFile } from './runs'

export const fmtDate = (iso) => new Date(iso).toLocaleString()
export const newest = (runs, role) => [...runs].filter((r) => r.role === role).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]

export function download(runs, name) {
  const blob = new Blob([exportFile(runs)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
export const fileName = (suffix) => `fingerprint-lab-${suffix}-${new Date().toISOString().slice(0, 10)}.json`
