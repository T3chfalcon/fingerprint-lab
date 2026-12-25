/**
 * Minimal hash router (#/path). Hash routing needs no server configuration,
 * works from the FastAPI static mount and the Vite dev server alike, and adds
 * no dependency.
 */
import { useEffect, useState } from 'react'

export const SECTIONS = [
  { path: '/', label: 'Overview' },
  { path: '/experiments', label: 'Experiments' },
  { path: '/defence', label: 'Defence Lab' },
  { path: '/compare', label: 'Browser Comparison' },
  { path: '/reports', label: 'Research Reports' },
  { path: '/methodology', label: 'Methodology' },
  { path: '/about', label: 'About & Privacy' },
]

/** Turn "#/experiments/hsts" into { section: '/experiments', param: 'hsts' }. */
export function parseRoute(hash) {
  const path = (hash || '').replace(/^#/, '').replace(/\/+$/, '') || '/'
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return { section: '/', param: null }
  const section = `/${parts[0]}`
  const known = SECTIONS.some((s) => s.path === section)
  return known ? { section, param: parts[1] ?? null } : { section: 'not-found', param: path }
}

export function href(path) {
  return `#${path}`
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.hash))
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
