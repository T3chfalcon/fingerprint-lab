/**
 * The four labels every displayed result carries, so readers always know
 * whether they are looking at a measurement, an observation, a simulation or
 * a conclusion.
 */
export const SOURCES = {
  browser: { label: 'Browser-measured', hint: 'Computed by JavaScript inside your browser.', cls: 'border-line-strong text-fg-2' },
  server: { label: 'Server-observed', hint: 'Seen by the lab’s own server when your browser contacted it.', cls: 'border-line-strong text-fg-2' },
  simulated: { label: 'Simulated', hint: 'Real server code, with part of the browser’s behaviour modelled in JavaScript. Not evidence about your browser’s own defences.', cls: 'border-warn text-warn' },
  inferred: { label: 'Inferred', hint: 'A conclusion calculated from measurements, not a measurement itself.', cls: 'border-accent text-accent' },
}
