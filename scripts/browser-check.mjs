#!/usr/bin/env node
/**
 * Research validation: run the lab's real measurement code in locally
 * installed browsers and record what they report.
 *
 *   node scripts/browser-check.mjs [--url http://localhost:5173] [--runs 2] [--out docs/observations]
 *                                  [--only firefox] [--images yes] [--reid yes] [--name file.json]
 *   node scripts/browser-check.mjs --defence yes   (Defence Lab end-to-end check, see below)
 *   node scripts/browser-check.mjs --compare yes   (Browser Comparison end-to-end check, see below)
 *   node scripts/browser-check.mjs --report yes --from runs.json --pdf out.pdf   (Research Reports print check)
 *
 * - Needs the Vite dev server running (the script imports the probe modules
 *   from /src, so it tests exactly the code the app uses).
 * - Every run uses a brand-new temporary browser profile, deleted afterwards.
 *   Your real browser profiles are never opened or modified.
 * - Each configuration is launched `--runs` times. Separate launches are
 *   separate browser sessions, which is how cross-session stability is tested.
 * - Headless browsers may render with a software GPU; results describe the
 *   headless configuration, not necessarily a visible desktop window.
 *   --headful yes opens normal, visible windows instead (they close by themselves).
 *   The browser then uses the real display and GPU, so the output contains this
 *   machine's real screen and timezone: run scripts/redact-timezone.mjs before publishing.
 *
 * Chromium-family browsers are driven over the Chrome DevTools Protocol,
 * Firefox over WebDriver BiDi. No third-party packages are used.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []))
const LAB_URL = args.url || 'http://localhost:5173'
const RUNS = Number(args.runs || 2)
const OUT_DIR = args.out || 'docs/observations'
// --images yes: also store the canvas PNGs so differences between sessions can be inspected.
const SAVE_IMAGES = args.images === 'yes'
const ONLY = args.only ? args.only.toLowerCase() : null
// --reid yes: also run the re-identification experiment against the local lab server
// (sends the same hashes the app sends; they are deleted again at the end).
const REID = args.reid === 'yes'
// --defence yes: drive the real Defence Lab page (Run all → choose role → Save) in
// Firefox default (before), Firefox default again (control) and Firefox with
// resistFingerprinting (after), and write the saved runs as an importable file.
const DEFENCE = args.defence === 'yes'
// --compare yes: save runs through the real Browser Comparison page in every installed
// browser configuration, twice each (separate sessions), so same-browser repeat runs
// and cross-browser comparisons can be made from one importable file.
const COMPARE = args.compare === 'yes'
// --headful yes: visible browser windows on the real display instead of headless mode.
const HEADFUL = args.headful === 'yes'
const DEVICE_LABEL = HEADFUL ? 'test machine (visible window)' : 'test machine (headless)'
// --window maximized|normal (visible mode only): window state, which can affect screen-related values.
const WINDOW = args.window || null
const WINDOW_FLAGS = { maximized: ['--start-maximized'], normal: ['--window-size=1000,700', '--window-position=40,40'] }
const CHROMIUM_MODE = HEADFUL ? ['--new-window', ...(WINDOW_FLAGS[WINDOW] || [])] : ['--headless=new']
const FIREFOX_MODE = HEADFUL ? [] : ['--headless']
// --report yes: import a runs file into the Research Reports page in headless Brave,
// generate a browser-comparison report through the page, and print it with the
// browser's own print-to-PDF (the same path as "Save as PDF").
const REPORT = args.report === 'yes'
// --crosssite yes: linkability research. In each browser session, measure on two
// different sites (localhost and 127.0.0.1 are separate sites to the browser), and
// repeat over --runs sessions. Records which stable-fingerprint parts stay identical
// across sites and across sessions. Probe modules are imported directly, as in the
// default mode; nothing is sent to the lab's server.
const CROSSSITE = args.crosssite === 'yes'
// --brave-qa yes: open Brave's own farbling QA page (dev-pages.brave.software) in
// fresh Brave sessions and record the values it displays, to compare our probes
// with Brave's own test across browser relaunches. Visits only that public page.
const BRAVE_QA = args['brave-qa'] === 'yes'
const BRAVE_QA_URLS = ['https://dev-pages.brave.software/fingerprinting/farbling.html']
const SITE_URLS = (args.sites || 'http://localhost:5173/,http://127.0.0.1:5173/').split(',')

const CONFIGS = [
  { name: 'Brave (default Shields)', engine: 'chromium', bin: 'brave-browser' },
  { name: 'Firefox (default)', engine: 'firefox', bin: 'firefox', prefs: {} },
  { name: 'Firefox (default, device pixel ratio 2)', engine: 'firefox', bin: 'firefox', prefs: { 'layout.css.devPixelsPerPx': '2.0' } },
  { name: 'Firefox (privacy.resistFingerprinting)', engine: 'firefox', bin: 'firefox', prefs: { 'privacy.resistFingerprinting': true } },
  { name: 'Firefox (fingerprintingProtection)', engine: 'firefox', bin: 'firefox', prefs: { 'privacy.fingerprintingProtection': true } },
]

// Runs inside the page. Imports the app's own probe modules and summarises them.
const PROBE_EXPRESSION = `(async (saveImages = ${SAVE_IMAGES}, reid = ${REID}) => {
  const { probeRendering } = await import('/src/lib/probes/rendering.js')
  const { probeHardware } = await import('/src/lib/probes/hardware.js')
  const { measureTimerResolution } = await import('/src/lib/probes/timing.js')
  const { harvestIce } = await import('/src/lib/probes/webrtc.js')
  const r = await probeRendering()
  const h = await probeHardware()
  const t = measureTimerResolution()
  const w = await harvestIce({ stunUrl: '', timeoutMs: 3000 })
  const ka = (k) => k ? { ok: k.ok, mismatched: k.mismatched, total: k.total, maxDelta: k.maxDelta, error: k.error } : null
  const val = (v) => (v && v.unavailable ? 'UNAVAILABLE: ' + v.reason : v)
  let reidResult = null
  if (reid) {
    const { buildCorrelationFingerprint } = await import('/src/lib/fingerprint.js')
    const corr = await buildCorrelationFingerprint({ rendering: { data: r }, hardware: { data: h } })
    const res = await fetch('/api/beacon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fingerprint: corr.fingerprint, components: corr.components }) })
    const body = await res.json()
    reidResult = { fingerprint: corr.fingerprint, included: Object.keys(corr.components), seen_before: body.seen_before, comparison: body.comparison }
  }
  return JSON.stringify({
    userAgent: navigator.userAgent,
    canvas: r.canvas.error || r.canvas.blocked ? { error: r.canvas.error || r.canvas.reason } : { hash: r.canvas.pixelHash, pngHash: r.canvas.pngHash, dataUrl: saveImages ? r.canvas.dataUrl : undefined, verdict: r.canvas.verdict, repeatIdentical: r.canvas.repeatIdentical, changedPixels: r.canvas.changedPixels, knownAnswer: ka(r.canvas.knownAnswer) },
    webgl: !r.webgl.supported || r.webgl.error ? { error: r.webgl.error || r.webgl.reason } : { unmaskedRenderer: val(r.webgl.identity.unmaskedRenderer), renderer: r.webgl.identity.renderer, imageHash: r.webgl.image.hash, verdict: r.webgl.image.verdict, knownAnswer: ka(r.webgl.image.knownAnswer), imageError: r.webgl.image.error },
    audio: !r.audio.supported || r.audio.error ? { error: r.audio.error || r.audio.reason } : { hash: r.audio.hash, sum: r.audio.sum, verdict: r.audio.verdict, knownAnswer: ka(r.audio.knownAnswer) },
    hardware: { dpr: h.screen.devicePixelRatio, cores: val(h.hardware.hardwareConcurrency), memory: val(h.hardware.deviceMemory), touch: val(h.hardware.maxTouchPoints), platform: val(h.hardware.platform), clientHints: h.clientHints.supported, fonts: h.fonts.detected.length + '/' + h.fonts.tested, timezone: h.locale.timezone, screen: h.screen.width + 'x' + h.screen.height },
    timer: { minStepMs: t.minStepMs, jitter: t.jitterDetected, error: t.error },
    webrtc: w.supported === false ? { unavailable: w.reason } : { error: w.error, candidates: w.candidates.map((c) => c.type + ':' + c.scope) },
    reid: reidResult,
  })
})()`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const DEFENCE_CONFIGS = [
  { name: 'Firefox (default) — before', role: 'before', engine: 'firefox', bin: 'firefox', prefs: {} },
  { name: 'Firefox (default) — control', role: 'control', engine: 'firefox', bin: 'firefox', prefs: {} },
  { name: 'Firefox (privacy.resistFingerprinting) — after', role: 'after', engine: 'firefox', bin: 'firefox', prefs: { 'privacy.resistFingerprinting': true } },
]

const COMPARE_CONFIGS = [
  { name: 'Firefox (default)', engine: 'firefox', bin: 'firefox', prefs: {} },
  { name: 'Firefox (privacy.resistFingerprinting)', engine: 'firefox', bin: 'firefox', prefs: { 'privacy.resistFingerprinting': true } },
  { name: 'Firefox (privacy.fingerprintingProtection)', engine: 'firefox', bin: 'firefox', prefs: { 'privacy.fingerprintingProtection': true } },
  { name: 'Brave (default Shields)', engine: 'chromium', bin: 'brave-browser' },
  { name: 'Chromium', engine: 'chromium', bin: 'chromium' },
  { name: 'Chromium (chromium-browser)', engine: 'chromium', bin: 'chromium-browser' },
  { name: 'Google Chrome', engine: 'chromium', bin: 'google-chrome' },
]

// Uses the page exactly as a person would: buttons, the role menu and the name field.
const defenceExpression = (cfg, { page = '#/defence', deviceLabel = null } = {}) => `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(250) } throw new Error('timed out: ' + what) }
  const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(text))
  const setValue = (el, value) => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  location.hash = ${JSON.stringify(page)}
  await until(() => button('Run all experiments'), 10000, 'Defence Lab page')
  button('Run all experiments').click()
  await sleep(500)
  await until(() => button('Run all experiments') && !button('Run all experiments').disabled, 180000, 'experiments to finish')
  const status = document.body.textContent.match(/\\d of 5 experiments complete/)?.[0]
  const select = document.querySelector('select')
  setValue(select, ${JSON.stringify(cfg.role)})
  setValue(document.querySelector('input[placeholder]'), ${JSON.stringify(cfg.name)})
  const device = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Device'))?.querySelector('input')
  if (${JSON.stringify(deviceLabel)} && device) setValue(device, ${JSON.stringify(deviceLabel)})
  await until(() => !/reportsitselfasreading/.test(document.body.textContent.replace(/\\s+/g, '')), 10000, 'browser self-report')
  await sleep(200)
  button('Save as').click()
  await until(() => /Saved “/.test(document.body.textContent), 15000, 'save confirmation')
  const runs = JSON.parse(localStorage.getItem('fplab.runs.v1'))
  return JSON.stringify({ userAgent: navigator.userAgent, status, run: runs[runs.length - 1] })
})()`

/**
 * Stop the browser and everything it started. Launchers such as `brave-browser`
 * are scripts that start the real browser as a child, so the whole process
 * group is signalled (the browser is spawned with `detached: true`).
 */
async function stop(proc) {
  const signalGroup = (sig) => {
    try {
      process.kill(-proc.pid, sig)
    } catch {
      // ESRCH: the group has already exited.
    }
  }
  const groupAlive = () => {
    try {
      process.kill(-proc.pid, 0)
      return true
    } catch {
      return false
    }
  }
  signalGroup('SIGTERM')
  for (let i = 0; i < 25 && groupAlive(); i++) await sleep(200)
  if (groupAlive()) {
    signalGroup('SIGKILL')
    for (let i = 0; i < 10 && groupAlive(); i++) await sleep(200)
  }
}

function rpc(url) {
  const ws = new WebSocket(url)
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(typeof msg.error === 'string' ? `${msg.error}: ${msg.message}` : JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  }
  const open = new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error(`WebSocket connection to ${url} failed`))
  })
  return {
    open,
    send(method, params = {}, extra = {}) {
      const msgId = ++id
      ws.send(JSON.stringify({ id: msgId, method, params, ...extra }))
      return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }))
    },
    close: () => ws.close(),
  }
}

async function waitFor(fn, timeoutMs, what) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const v = await fn().catch(() => null)
    if (v) return v
    await sleep(250)
  }
  throw new Error(`Timed out waiting for ${what}`)
}

/** With `urls`, the expression runs on each URL in turn in the same browser session and an array is returned. */
async function runChromium(cfg, profile, expression = PROBE_EXPRESSION, urls = null) {
  // A relaunched profile still holds the previous session's port file; remove it so we wait for the new one.
  await rm(join(profile, 'DevToolsActivePort'), { force: true })
  const proc = spawn(cfg.bin, [...CHROMIUM_MODE, '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', detached: true })
  try {
    const portFile = join(profile, 'DevToolsActivePort')
    const port = await waitFor(async () => existsSync(portFile) && (await readFile(portFile, 'utf8')).split('\n')[0], 20000, 'DevTools port')
    const targets = await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json(), 10000, 'targets')
    const page = targets.find((t) => t.type === 'page')
    const c = rpc(page.webSocketDebuggerUrl)
    await c.open
    const out = []
    for (const url of urls || [LAB_URL]) {
      await c.send('Page.navigate', { url })
      await sleep(300)
      await waitFor(async () => (await c.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })).result.value === 'complete', 20000, 'page load')
      const res = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
      out.push(JSON.parse(res.result.value))
    }
    c.close()
    return urls ? out : out[0]
  } finally {
    await stop(proc)
  }
}

async function runFirefox(cfg, profile, port, expression = PROBE_EXPRESSION, urls = null) {
  const prefs = {
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
    'browser.aboutwelcome.enabled': false,
    ...cfg.prefs,
  }
  await writeFile(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'))
  const proc = spawn(cfg.bin, [...FIREFOX_MODE, '--no-remote', '--profile', profile, '--remote-debugging-port', String(port)], { stdio: 'ignore', detached: true })
  try {
    const c = await waitFor(async () => {
      const conn = rpc(`ws://127.0.0.1:${port}/session`)
      await conn.open
      return conn
    }, 30000, 'WebDriver BiDi endpoint')
    await c.send('session.new', { capabilities: {} })
    const tree = await c.send('browsingContext.getTree', {})
    const context = tree.contexts[0].context
    const out = []
    for (const url of urls || [LAB_URL]) {
      await c.send('browsingContext.navigate', { context, url, wait: 'complete' })
      const res = await c.send('script.evaluate', { expression, target: { context }, awaitPromise: true })
      if (res.type === 'exception') throw new Error(res.exceptionDetails?.text || 'script exception')
      out.push(JSON.parse(res.result.value))
    }
    await c.send('browser.close', {}).catch(() => {})
    c.close()
    return urls ? out : out[0]
  } finally {
    await stop(proc)
  }
}

/**
 * Run one browser session with a time limit. A session that stalls (for example
 * a script evaluation that never returns) is abandoned, every process using its
 * temporary profile is stopped, and the session is recorded as failed.
 */
const SESSION_LIMIT_MS = 120000
async function withSessionLimit(profile, run) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`session did not finish within ${SESSION_LIMIT_MS / 1000} s`)), SESSION_LIMIT_MS)
  })
  try {
    return await Promise.race([run(), limit])
  } catch (e) {
    await killByProfile(profile)
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Stop every process whose command line names this temporary profile. */
async function killByProfile(profile) {
  const { readdir } = await import('node:fs/promises')
  const pids = []
  for (const pid of await readdir('/proc').catch(() => [])) {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue
    const cmd = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
    if (cmd.includes(profile)) pids.push(Number(pid))
  }
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    for (const pid of pids) {
      try {
        process.kill(pid, sig)
      } catch {
        // already exited
      }
    }
    await sleep(1500)
  }
}

function commandExists(bin) {
  return (process.env.PATH || '').split(':').some((dir) => existsSync(join(dir, bin)))
}

let port = 9341

if (DEFENCE) {
  const saved = []
  for (const cfg of DEFENCE_CONFIGS) {
    const profile = await mkdtemp(join(tmpdir(), 'fplab-profile-'))
    try {
      const data = await runFirefox(cfg, profile, port++, defenceExpression(cfg))
      saved.push(data.run)
      console.log(`- ${cfg.name}: ${data.status}; saved ${data.run.signals.length} signals`)
    } catch (e) {
      console.log(`- ${cfg.name}: FAILED ${e.message || e}`)
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    }
  }
  await mkdir(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, args.name || `defence-runs-${new Date().toISOString().slice(0, 10)}.json`)
  // Same format as the page's "Export all to file", so it can be imported into the Defence Lab.
  await writeFile(file, JSON.stringify({ format: 'fingerprint-lab-runs', version: 1, exportedAt: new Date().toISOString(), runs: saved }, null, 2))
  console.log(`\nWrote ${file}`)
  process.exit(0)
}

if (COMPARE) {
  const saved = []
  for (const cfg of COMPARE_CONFIGS) {
    if (!commandExists(cfg.bin)) {
      console.log(`- ${cfg.name}: skipped (${cfg.bin} not installed)`)
      continue
    }
    for (let i = 1; i <= RUNS; i++) {
      const runCfg = { ...cfg, role: 'browser', name: `${cfg.name} — session ${i}` }
      const profile = await mkdtemp(join(tmpdir(), 'fplab-profile-'))
      try {
        const expr = defenceExpression(runCfg, { page: '#/compare', deviceLabel: DEVICE_LABEL })
        const data = cfg.engine === 'firefox' ? await runFirefox(runCfg, profile, port++, expr) : await runChromium(runCfg, profile, expr)
        saved.push(data.run)
        console.log(`- ${runCfg.name}: ${data.status}; saved ${data.run.signals.length} signals; UA ${data.userAgent}`)
      } catch (e) {
        console.log(`- ${runCfg.name}: FAILED ${e.message || e}`)
      } finally {
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
      }
    }
  }
  await mkdir(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, args.name || `browser-comparison-runs-${new Date().toISOString().slice(0, 10)}.json`)
  await writeFile(file, JSON.stringify({ format: 'fingerprint-lab-runs', version: 2, exportedAt: new Date().toISOString(), runs: saved }, null, 2))
  console.log(`\nWrote ${file}`)
  process.exit(0)
}

const CROSSSITE_EXPRESSION = `(async () => {
  const { probeRendering } = await import('/src/lib/probes/rendering.js')
  const { probeHardware } = await import('/src/lib/probes/hardware.js')
  const { buildCorrelationFingerprint } = await import('/src/lib/fingerprint.js')
  const r = await probeRendering()
  const h = await probeHardware()
  const corr = await buildCorrelationFingerprint({ rendering: { data: r }, hardware: { data: h } })
  const val = (v) => (v && v.unavailable ? 'UNAVAILABLE' : v)
  return JSON.stringify({
    site: location.origin,
    userAgent: navigator.userAgent,
    fingerprint: corr.fingerprint,
    components: corr.components,
    verdicts: { canvas: r.canvas.verdict || r.canvas.error || r.canvas.reason, webglImage: r.webgl.image?.verdict, audio: r.audio.verdict || r.audio.reason },
    values: { cores: val(h.hardware.hardwareConcurrency), memory: val(h.hardware.deviceMemory), fonts: h.fonts.detected.length + '/' + h.fonts.tested, dpr: h.screen.devicePixelRatio, screen: h.screen.width + 'x' + h.screen.height, renderer: r.webgl.supported ? val(r.webgl.identity.unmaskedRenderer) : 'no webgl' },
  })
})()`

const BRAVE_QA_EXPRESSION = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const read = () => {
    const out = {}
    for (const tr of document.querySelectorAll('table tr')) {
      const cells = [...tr.children].map((c) => c.textContent.trim())
      if (cells.length >= 5 && cells[0] && !/^Feature$/.test(cells[0])) out[cells[0]] = cells[4]
    }
    return out
  }
  // The page computes nothing until its Start button is pressed.
  for (let i = 0; i < 40 && !(document.getElementById('start') && !document.getElementById('start').disabled); i++) await sleep(250)
  document.getElementById('start').click()
  for (let i = 0; i < 120 && document.getElementById('start').textContent.trim() !== 'Finished'; i++) await sleep(250)
  await sleep(1000)
  const v = read()
  // Context for interpreting the hashes: what this page itself sees.
  let renderer = null
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    renderer = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) + ' ~ ' + gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  } catch (e) {
    renderer = 'error: ' + e.message
  }
  const context = { screen: screen.width + 'x' + screen.height, available: screen.availWidth + 'x' + screen.availHeight, outer: outerWidth + 'x' + outerHeight, inner: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio, renderer }
  return JSON.stringify({ site: location.href, userAgent: navigator.userAgent, thisPage: v, context })
})()`

if (BRAVE_QA) {
  // --reuse-profile yes: relaunch the same profile each session (the QA page's own
  // "close and relaunch the browser" instruction) instead of a new profile each time.
  const REUSE = args['reuse-profile'] === 'yes'
  const shared = REUSE ? await mkdtemp(join(tmpdir(), 'fplab-profile-')) : null
  const sessions = []
  for (let i = 1; i <= RUNS; i++) {
    const profile = shared || (await mkdtemp(join(tmpdir(), 'fplab-profile-')))
    try {
      const [res] = await withSessionLimit(profile, () => runChromium({ bin: 'brave-browser' }, profile, BRAVE_QA_EXPRESSION, BRAVE_QA_URLS))
      sessions.push(res)
      console.log(`- Brave session ${i}: ${Object.keys(res.thisPage).length} rows read`)
    } catch (e) {
      sessions.push({ error: String(e.message || e) })
      console.log(`- Brave session ${i}: FAILED ${e.message || e}`)
    } finally {
      if (!shared) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    }
  }
  if (shared) await rm(shared, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  const ok = sessions.filter((x) => x.thisPage)
  const features = [...new Set(ok.flatMap((x) => Object.keys(x.thisPage)))]
  const acrossSessions = Object.fromEntries(features.map((f) => [f, { values: ok.map((x) => x.thisPage[f]), same: ok.length >= 2 ? new Set(ok.map((x) => x.thisPage[f])).size === 1 : null }]))
  await mkdir(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, args.name || `brave-qa-page-${new Date().toISOString().slice(0, 10)}.json`)
  await writeFile(file, JSON.stringify({ date: new Date().toISOString(), mode: HEADFUL ? 'visible windows' : 'headless', window: WINDOW || 'default', profile: REUSE ? 'same profile relaunched' : 'new profile each session', page: BRAVE_QA_URLS[0], sessions: ok.length, acrossSessions, raw: sessions }, null, 2))
  console.log(`\nWrote ${file}`)
  process.exit(0)
}

if (CROSSSITE) {
  const configs = COMPARE_CONFIGS.filter((c) => commandExists(c.bin) && (!ONLY || c.name.toLowerCase().includes(ONLY)))
  const results = []
  for (const cfg of configs) {
    const sessions = []
    for (let i = 1; i <= RUNS; i++) {
      const profile = await mkdtemp(join(tmpdir(), 'fplab-profile-'))
      try {
        const p = port++
        const perSite = await withSessionLimit(profile, () => (cfg.engine === 'firefox' ? runFirefox(cfg, profile, p, CROSSSITE_EXPRESSION, SITE_URLS) : runChromium(cfg, profile, CROSSSITE_EXPRESSION, SITE_URLS)))
        sessions.push(perSite)
        console.log(`- ${cfg.name} session ${i}: ${perSite.map((x) => x.site + ' ' + x.fingerprint.slice(0, 10)).join(' | ')}`)
      } catch (e) {
        sessions.push({ error: String(e.message || e) })
        console.log(`- ${cfg.name} session ${i}: FAILED ${e.message || e}`)
      } finally {
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
      }
    }
    // For every component: is it identical across sites (same session) and across sessions (same site)?
    const ok = sessions.filter((x) => Array.isArray(x))
    const keys = [...new Set(ok.flatMap((sess) => sess.flatMap((m) => Object.keys(m.components))))]
    const same = (vals) => (vals.length >= 2 && vals.every((v) => v !== undefined) ? new Set(vals).size === 1 : null)
    const components = Object.fromEntries(
      keys.map((k) => [
        k,
        {
          sameAcrossSites: ok.map((sess) => same(sess.map((m) => m.components[k]))),
          sameAcrossSessions: SITE_URLS.map((_, si) => same(ok.map((sess) => sess[si]?.components[k]))),
          sameEverywhere: same(ok.flatMap((sess) => sess.map((m) => m.components[k]))),
        },
      ]),
    )
    results.push({ config: cfg.name, sessions, components, fullFingerprintSameEverywhere: same(ok.flatMap((sess) => sess.map((m) => m.fingerprint))) })
  }
  await mkdir(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, args.name || `cross-site-linkability-${new Date().toISOString().slice(0, 10)}.json`)
  await writeFile(file, JSON.stringify({ date: new Date().toISOString(), mode: HEADFUL ? 'visible windows' : 'headless', sites: SITE_URLS, sessionsPerConfig: RUNS, results }, null, 2))
  console.log(`\nWrote ${file}`)
  process.exit(0)
}

if (REPORT) {
  const runsText = await readFile(args.from, 'utf8')
  const profile = await mkdtemp(join(tmpdir(), 'fplab-profile-'))
  const proc = spawn('brave-browser', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', detached: true })
  try {
    const portFile = join(profile, 'DevToolsActivePort')
    const port = await waitFor(async () => existsSync(portFile) && (await readFile(portFile, 'utf8')).split('\n')[0], 20000, 'DevTools port')
    const targets = await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json(), 10000, 'targets')
    const c = rpc(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
    await c.open
    await c.send('Page.navigate', { url: `${LAB_URL}/#/reports` })
    await waitFor(async () => (await c.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })).result.value === 'complete', 20000, 'page load')
    const expression = `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const until = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(200) } throw new Error('timed out: ' + what) }
      const input = await until(() => document.querySelector('[data-testid="import-input"]'), 10000, 'import input')
      const dt = new DataTransfer()
      dt.items.add(new File([${JSON.stringify(runsText)}], 'runs.json', { type: 'application/json' }))
      input.files = dt.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await until(() => /Imported \\d+ run/.test(document.body.textContent), 10000, 'import')
      ;[...document.querySelectorAll('[role=radio]')].find((b) => b.textContent.startsWith('A comparison of two browsers')).click()
      await sleep(200)
      const pick = (label, start) => {
        const l = [...document.querySelectorAll('label')].find((x) => x.textContent.startsWith(label))
        const sel = l.querySelector('select')
        const o = [...sel.options].find((x) => x.text.startsWith(start))
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, o.value)
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      }
      pick('Browser A', ${JSON.stringify(args.a || 'Firefox (default) — session 1')})
      pick('Browser B', ${JSON.stringify(args.b || 'Brave (default Shields) — session 1')})
      pick('Repeat run of A', ${JSON.stringify(args.ra || 'Firefox (default) — session 2')})
      pick('Repeat run of B', ${JSON.stringify(args.rb || 'Brave (default Shields) — session 2')})
      await sleep(200)
      ;[...document.querySelectorAll('button')].find((b) => b.textContent === 'Generate report').click()
      await until(() => document.getElementById('report'), 10000, 'report')
      return document.getElementById('report').querySelector('h1').textContent
    })()`
    const res = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
    const pdf = await c.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true })
    await writeFile(args.pdf, Buffer.from(pdf.data, 'base64'))
    console.log(`Report "${res.result.value}" printed to ${args.pdf}`)
    c.close()
  } finally {
    await stop(proc)
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  process.exit(0)
}

const results = []
for (const cfg of CONFIGS.filter((c) => !ONLY || c.name.toLowerCase().includes(ONLY))) {
  if (!commandExists(cfg.bin)) {
    console.log(`- ${cfg.name}: skipped (${cfg.bin} not installed)`)
    results.push({ config: cfg.name, skipped: `${cfg.bin} not installed` })
    continue
  }
  const runs = []
  for (let i = 0; i < RUNS; i++) {
    const profile = await mkdtemp(join(tmpdir(), 'fplab-profile-'))
    try {
      const data = cfg.engine === 'firefox' ? await runFirefox(cfg, profile, port++) : await runChromium(cfg, profile)
      runs.push(data)
      console.log(`- ${cfg.name} run ${i + 1}: canvas=${data.canvas.verdict || data.canvas.error} webgl=${data.webgl.verdict || data.webgl.error} audio=${data.audio.verdict || data.audio.error}` +
        (data.reid ? ` | reid: ${data.reid.seen_before ? 'recognised' : data.reid.comparison ? `partial (matched ${data.reid.comparison.matching.join(',')}; changed ${data.reid.comparison.differing.join(',') || '-'})` : 'not recognised'}` : ''))
    } catch (e) {
      runs.push({ error: String(e.message || e) })
      console.log(`- ${cfg.name} run ${i + 1}: FAILED ${e.message || e}`)
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    }
  }
  const ok = runs.filter((r) => !r.error)
  if (REID) {
    // Remove what this configuration stored on the lab server.
    for (const fp of new Set(ok.map((r) => r.reid?.fingerprint).filter(Boolean))) {
      await fetch(`${LAB_URL}/api/beacon/${fp}`, { method: 'DELETE' }).catch((e) => console.warn('cleanup failed', e.message))
    }
  }
  const sameAcross = (pick) => (ok.length >= 2 ? new Set(ok.map(pick)).size === 1 : null)
  results.push({
    config: cfg.name,
    runs,
    acrossSessions: {
      canvasPixelHashSame: sameAcross((r) => r.canvas.hash),
      canvasPngHashSame: sameAcross((r) => r.canvas.pngHash),
      webglImageHashSame: sameAcross((r) => r.webgl.imageHash),
      audioHashSame: sameAcross((r) => r.audio.hash),
    },
  })
}

await mkdir(OUT_DIR, { recursive: true })
const stamp = new Date().toISOString().slice(0, 10)
const file = join(OUT_DIR, args.name || `browser-check-${stamp}.json`)
await writeFile(file, JSON.stringify({ date: new Date().toISOString(), labUrl: LAB_URL, runsPerConfig: RUNS, results }, null, 2))
console.log(`\nWrote ${file}`)
