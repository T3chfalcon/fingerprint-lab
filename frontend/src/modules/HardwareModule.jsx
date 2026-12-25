import { ModuleCard } from '../components/ModuleCard'
import { Badge, HashLine, KVTable, Section } from '../components/ui'
import { BREAKDOWNS } from '../content/breakdowns'
import { isUnavailable } from '../lib/availability'
import { fmtMs } from '../lib/format'

const withUnit = (v, unit) => (isUnavailable(v) ? v : `${v} ${unit}`)

function hintRows(high) {
  return Object.entries(high)
    .filter(([k]) => !['brands', 'mobile', 'platform'].includes(k))
    .map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? `${x.brand} ${x.version}` : x)) : v])
}

export function HardwareModule({ state, onRun, flags }) {
  const d = state?.data
  const ch = d?.clientHints
  return (
    <ModuleCard id="hardware" state={state} onRun={onRun} flags={flags} breakdown={BREAKDOWNS.hardware}>
      {d && (
        <>
          <p className="max-w-[68ch] text-sm text-fg-2">
            These are the values the browser reports. Privacy features can round, cap or replace them, so they do not always match the real hardware. Values the browser does not expose are marked <em>Unavailable</em> with the reason.
          </p>

          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Display" source="browser">
              <KVTable
                rows={[
                  ['Screen', `${d.screen.width} × ${d.screen.height}`],
                  ['Available area', `${d.screen.availWidth} × ${d.screen.availHeight}`],
                  ['Page viewport', `${d.screen.innerWidth} × ${d.screen.innerHeight}`],
                  ['Window', `${d.screen.outerWidth} × ${d.screen.outerHeight}`],
                  ['Device pixel ratio', d.screen.devicePixelRatio],
                  ['Colour depth', `${d.screen.colorDepth} bit`],
                  ['Orientation', d.screen.orientation],
                ]}
              />
            </Section>
            <Section title="Hardware" source="browser">
              <KVTable
                rows={[
                  ['Logical CPU cores', d.hardware.hardwareConcurrency],
                  ['Memory class', withUnit(d.hardware.deviceMemory, 'GB (approximate: browsers round this value)')],
                  ['Max touch points', d.hardware.maxTouchPoints],
                  ['Platform', d.hardware.platform],
                  ['Vendor', d.hardware.vendor],
                  ['oscpu', d.hardware.oscpu],
                  ['Storage quota', isUnavailable(d.storage) ? d.storage : `${d.storage.quotaGB} GB (browser’s limit, not disk size)`],
                  ['Media devices', isUnavailable(d.mediaDevices) ? d.mediaDevices : `${d.mediaDevices.counts.audioinput} microphone · ${d.mediaDevices.counts.videoinput} camera · ${d.mediaDevices.counts.audiooutput} output`],
                ]}
              />
            </Section>
            <Section title="Locale" source="browser">
              <KVTable
                rows={[
                  ['Timezone', d.locale.timezone],
                  ['UTC offset', `${-d.locale.timezoneOffset / 60} h`],
                  ['Languages', d.locale.languages],
                  ['Locale', d.locale.locale],
                  ['Calendar', d.locale.calendar],
                  ['Numbering', d.locale.numberingSystem],
                  ['Hour cycle', d.locale.hourCycle],
                ]}
              />
            </Section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="User-Agent Client Hints" source="browser" right={<Badge tone={ch.supported ? 'warn' : 'ok'}>{ch.supported ? 'exposed' : 'not available'}</Badge>}>
              {ch.supported ? (
                <KVTable
                  rows={[
                    ['brands', (ch.low.brands || []).map((b) => `${b.brand} ${b.version}`)],
                    ['mobile', ch.low.mobile],
                    ['platform', ch.low.platform],
                    ...(isUnavailable(ch.high) ? [['high-entropy values', ch.high]] : hintRows(ch.high)),
                  ]}
                />
              ) : (
                <p className="text-sm text-muted">{ch.reason}</p>
              )}
              <KVTable
                className="mt-3"
                rows={[
                  ['userAgent', d.browser.userAgent],
                  ['webdriver', d.browser.webdriver],
                  ['doNotTrack', d.browser.doNotTrack],
                  ['globalPrivacyControl', d.browser.globalPrivacyControl],
                  ['pdfViewerEnabled', d.browser.pdfViewerEnabled],
                ]}
              />
            </Section>

            <Section title="Media features and connection" source="browser">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(d.media).map(([k, v]) => (
                  <Badge key={k} tone={v ? 'accent' : 'neutral'}>
                    {v ? '●' : '○'} {k}
                  </Badge>
                ))}
              </div>
              <KVTable
                className="mt-3"
                rows={
                  isUnavailable(d.browser.connection)
                    ? [['Network information', d.browser.connection]]
                    : [
                        ['connection.effectiveType', d.browser.connection.effectiveType],
                        ['connection.rtt', `${d.browser.connection.rtt} ms (rounded)`],
                        ['connection.downlink', `${d.browser.connection.downlink} Mbit/s (rounded)`],
                      ]
                }
              />
            </Section>
          </div>

          <Section title="Fonts detected by glyph measurement" source="inferred" right={<Badge>{d.fonts.detected.length} of {d.fonts.tested} · {fmtMs(d.fonts.ms, 0)}</Badge>}>
            <p className="mb-3 text-xs text-muted">Inferred, not read directly: a font counts as installed when sample text measures differently from the fallback fonts. Fonts that happen to share metrics with a fallback can be missed.</p>
            {d.fonts.detected.length ? (
              <div className="flex flex-wrap gap-1.5">
                {d.fonts.detected.map((f) => (
                  <span key={f} className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs" style={{ fontFamily: `"${f}", monospace` }}>
                    {f}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">No candidate fonts detected. Font visibility may be restricted (Firefox resistFingerprinting, Safari, Tor Browser) or only generic fonts are installed.</p>
            )}
          </Section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(d.hashes)
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <HashLine key={k} label={`SHA-256 (${k})`} hash={v} source="browser" />
              ))}
          </div>
        </>
      )}
    </ModuleCard>
  )
}
