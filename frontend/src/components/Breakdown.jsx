import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { BulletList } from './ui'

const SECTIONS = [
  { key: 'leaking', title: 'What is leaking' },
  { key: 'threat', title: 'Why it matters (threat model)' },
  { key: 'mitigate', title: 'How to mitigate' },
  { key: 'failures', title: 'Where defences fail or make you stand out' },
]

export function Breakdown({ content }) {
  const [open, setOpen] = useState(false)
  if (!content) return null
  return (
    <section className="panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-fg hover:bg-surface-2"
      >
        Technical Breakdown and Remediation
        <ChevronDown className={`size-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="grid gap-x-8 gap-y-6 border-t border-line px-4 py-5 md:grid-cols-2">
          {SECTIONS.map(({ key, title }) => (
            <div key={key}>
              <h4 className="mb-2 text-sm font-semibold text-fg">{title}</h4>
              <BulletList items={content[key]} className="leading-relaxed" />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
