import { ExposureBar } from '../components/ScoreViews'
import { ThemeToggle } from '../components/ThemeToggle'
import { EXPERIMENTS, EXPERIMENT_IDS } from '../content/experiments'
import { SECTIONS, href } from '../router'

function StatusDot({ status }) {
  const cls = { done: 'bg-ok', running: 'bg-accent', error: 'bg-crit' }[status] || 'bg-line-strong'
  return <span className={`size-1.5 shrink-0 rounded-full ${cls}`} aria-hidden />
}

function NavLink({ to, active, children, sub = false }) {
  return (
    <a
      href={href(to)}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded-md px-2.5 ${sub ? 'py-1 text-[13px]' : 'py-1.5 text-sm'} ${
        active ? 'bg-surface-2 font-medium text-fg' : 'text-fg-2 hover:bg-surface-2 hover:text-fg'
      }`}
    >
      {children}
    </a>
  )
}

export function AppShell({ route, results, health, scores, hasSignals, children }) {
  const apiDown = health && health.status !== 'ok'
  return (
    <div className="min-h-screen">
      <header className="relative z-20 border-b print:!hidden border-line bg-bg/90 backdrop-blur lg:sticky lg:top-0">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-4 px-4 sm:px-6">
          <a href={href('/')} className="text-[15px] font-semibold tracking-tight text-fg">
            Fingerprint Lab
          </a>
          <span className="hidden text-xs text-muted sm:inline">Browser privacy research platform</span>
          <div className="ml-auto flex items-center gap-3">
            <span className={`hidden items-center gap-1.5 text-xs sm:flex ${apiDown ? 'text-crit' : 'text-muted'}`} title={health?.error || ''}>
              <span className={`size-1.5 rounded-full ${health ? (apiDown ? 'bg-crit' : 'bg-ok') : 'bg-line-strong'}`} />
              {health ? (apiDown ? 'Server unreachable' : 'Server connected') : 'Connecting…'}
            </span>
            <ThemeToggle />
          </div>
        </div>
        <ExposureBar scores={scores} hasSignals={hasSignals} />
        {/* Compact navigation for narrow screens */}
        <nav className="flex gap-1 overflow-x-auto border-t border-line px-3 py-1.5 lg:hidden" aria-label="Sections">
          {SECTIONS.map((s) => (
            <a
              key={s.path}
              href={href(s.path)}
              className={`shrink-0 rounded-md px-2.5 py-1 text-[13px] ${route.section === s.path ? 'bg-surface-2 font-medium text-fg' : 'text-fg-2'}`}
            >
              {s.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1280px] gap-8 px-4 sm:px-6">
        <aside className="sticky print:!hidden top-[5.5rem] hidden h-[calc(100vh-5.5rem)] w-56 shrink-0 overflow-y-auto py-6 lg:block">
          <nav className="space-y-0.5" aria-label="Sections">
            {SECTIONS.map((s) => (
              <div key={s.path}>
                <NavLink to={s.path} active={route.section === s.path && !(s.path === '/experiments' && route.param)}>
                  {s.label}
                </NavLink>
                {s.path === '/experiments' && (
                  <div className="mt-0.5 mb-1 ml-2.5 space-y-0.5 border-l border-line pl-2">
                    {EXPERIMENT_IDS.map((id) => (
                      <NavLink key={id} sub to={`/experiments/${id}`} active={route.section === '/experiments' && route.param === id}>
                        <StatusDot status={results[id]?.status} />
                        <span className="truncate">{EXPERIMENTS[id].short}</span>
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 py-8 print:py-0">{children}</main>
      </div>
    </div>
  )
}
