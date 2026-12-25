import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { isUnavailable } from '../lib/availability'
import { SOURCES } from '../lib/sources'
import { fmtValue } from '../lib/format'

/** Renders text with `inline code` spans. */
export function RichText({ text }) {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((p, i) => (p.startsWith('`') && p.endsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : <span key={i}>{p}</span>))}
    </>
  )
}


/** Labels where a result comes from. Every displayed result carries one. */
export function SourceTag({ kind }) {
  const s = SOURCES[kind]
  if (!s) return null
  return (
    <span title={s.hint} className={`inline-flex shrink-0 items-center rounded-sm border px-1.5 py-px text-[10.5px] font-medium tracking-wide whitespace-nowrap uppercase ${s.cls}`}>
      {s.label}
    </span>
  )
}

export function SourceLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
      <span className="font-medium text-fg-2">Result labels:</span>
      {Object.entries(SOURCES).map(([k, s]) => (
        <span key={k} className="flex items-center gap-1.5">
          <SourceTag kind={k} />
          <span className="hidden sm:inline">{s.hint.split('.')[0]}.</span>
        </span>
      ))}
    </div>
  )
}

/** Renders an "unavailable" value with its reason, visibly different from a measurement. */
export function Unavailable({ value }) {
  return (
    <span className="font-sans text-[13px] text-muted italic">
      Unavailable — {value.reason}
    </span>
  )
}

const STATUS = {
  idle: ['Not run yet', 'text-muted'],
  running: ['Running…', 'text-accent'],
  done: ['Complete', 'text-ok'],
  error: ['Failed', 'text-crit'],
}

export function StatusText({ status }) {
  const [label, cls] = STATUS[status] || STATUS.idle
  return <span className={`text-sm ${cls}`}>{label}</span>
}

export function CopyButton({ value }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="shrink-0 rounded p-1 text-muted hover:bg-surface-2 hover:text-fg"
      title="Copy"
      aria-label="Copy value"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        } catch {
          // Clipboard permission denied: the value stays visible to select manually.
        }
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  )
}

export function HashLine({ label, hash, note, source }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface px-3 py-2.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="label">{label}</span>
          {source && <SourceTag kind={source} />}
        </div>
        <div className="mono mt-0.5 text-fg">{hash || '—'}</div>
        {note && <div className="mt-0.5 text-xs text-muted">{note}</div>}
      </div>
      {hash && <CopyButton value={hash} />}
    </div>
  )
}

/**
 * Key/value table. Uses a container query: side by side when its own column is
 * wide enough, stacked (label above value) when narrow — so long WebGL strings
 * never wrap one character per line.
 */
export function KVTable({ rows, className = '' }) {
  return (
    <dl className={`@container divide-y divide-line text-sm ${className}`}>
      {rows.map(([k, v, hint]) => (
        <div key={k} className="grid grid-cols-1 gap-x-4 gap-y-0.5 py-1.5 @md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
          <dt className="text-muted @md:truncate" title={hint || k}>
            {k}
          </dt>
          <dd className="mono text-fg">{isUnavailable(v) ? <Unavailable value={v} /> : fmtValue(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Section({ title, source, right, children, className = '' }) {
  return (
    <section className={`panel min-w-0 p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          {source && <SourceTag kind={source} />}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

const FLAG_STYLE = {
  critical: { label: 'Critical', cls: 'border-l-crit', tag: 'text-crit' },
  warning: { label: 'Warning', cls: 'border-l-warn', tag: 'text-warn' },
  ok: { label: 'Protected', cls: 'border-l-ok', tag: 'text-ok' },
  info: { label: 'Note', cls: 'border-l-line-strong', tag: 'text-muted' },
}
const FLAG_ORDER = { critical: 0, warning: 1, ok: 2, info: 3 }

export function FlagList({ flags }) {
  if (!flags?.length) return null
  const sorted = [...flags].sort((a, b) => (FLAG_ORDER[a.severity] ?? 9) - (FLAG_ORDER[b.severity] ?? 9))
  return (
    <ul className="space-y-2">
      {sorted.map((f, i) => {
        const s = FLAG_STYLE[f.severity] || FLAG_STYLE.info
        return (
          <li key={f.id || i} className={`rounded-md border border-l-[3px] border-line bg-surface px-3 py-2 text-sm ${s.cls}`}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className={`text-xs font-semibold tracking-wide uppercase ${s.tag}`}>{s.label}</span>
              <span className="font-medium text-fg">{f.title}</span>
              {f.source && <span className="ml-auto"><SourceTag kind={f.source} /></span>}
            </div>
            {f.detail && (
              <div className="mt-0.5 text-[13.5px] break-words text-fg-2">
                <RichText text={f.detail} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function Stat({ label, value, sub }) {
  return (
    <div className="panel px-3 py-2.5">
      <div className="label">{label}</div>
      <div className="mt-1 font-mono text-lg font-semibold text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  )
}

const BADGE_TONES = {
  neutral: 'bg-surface-2 text-fg-2',
  accent: 'bg-accent-soft text-accent',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  crit: 'bg-crit-soft text-crit',
}
// Older tone names kept so module code reads naturally.
const TONE_ALIASES = { slate: 'neutral', indigo: 'accent', green: 'ok', amber: 'warn', red: 'crit' }

export function Badge({ children, tone = 'neutral' }) {
  const cls = BADGE_TONES[TONE_ALIASES[tone] || tone] || BADGE_TONES.neutral
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] font-medium ${cls}`}>{children}</span>
}

/** Page heading used by every top-level section. */
export function PageHeader({ eyebrow, title, children }) {
  return (
    <header className="mb-8 max-w-[68ch]">
      {eyebrow && <div className="label mb-1">{eyebrow}</div>}
      <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
      {children && <div className="mt-2 text-fg-2">{children}</div>}
    </header>
  )
}

export function BulletList({ items, className = '' }) {
  return (
    <ul className={`space-y-1.5 text-sm text-fg-2 ${className}`}>
      {items.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-[0.6rem] size-1 shrink-0 rounded-full bg-muted" aria-hidden />
          <span>
            <RichText text={t} />
          </span>
        </li>
      ))}
    </ul>
  )
}
