import { BulletList, PageHeader } from '../components/ui'

const NEVER = [
  'No advertising, analytics or third-party scripts.',
  'No external fonts or content delivery networks — everything is served by the lab’s own server.',
  'No measurement is sent anywhere unless the experiment page says so before you run it.',
  'No identifier is kept about you without your explicit consent.',
]

const LEAVES = [
  'Timing, HSTS and WebRTC experiments make requests to this lab’s own server (described on each experiment page).',
  'The WebRTC experiment sends your user-agent, languages, timezone, platform and any IP addresses WebRTC found to this lab’s server for comparison. It is analysed and not stored.',
  'The STUN request (WebRTC experiment) goes to an external server, by default Google’s public STUN server. It is off until you turn it on.',
  'The re-identification check sends fingerprint hashes to this lab’s server only when you tick the consent box and press the button.',
  'Canvas, WebGL, Audio and Hardware measurements stay in your browser unless you choose the re-identification check.',
]

const SERVER_KEEPS = [
  'HSTS read results (which of the 25 names arrived over HTTPS) for one hour, keyed by a random session number.',
  'DNS lookup records for the optional DNS experiment for one hour, keyed by a random name.',
  'Fingerprint hashes you chose to send for the re-identification check, for one hour or until the server restarts.',
  'Rate-limit counters keyed by your IP address as the server sees it (a token count and a time, no request content), to stop abuse. They are dropped when newer addresses push them out or the server restarts.',
  'All of this lives in memory only, is never written to disk, and has a fixed maximum size.',
  'The Docker image disables per-request access logs. If you run the server another way, your web server may log IP addresses and paths — that is controlled by whoever operates it.',
]

const BROWSER_KEEPS = [
  '`lab.theme` — your light/dark choice.',
  '`lab.hsts.simulatedStore.v1` and `lab.hsts.mode` — the simulated HSTS memory and chosen mode.',
  '`lab.stun.enabled` and `lab.stun` — whether STUN is enabled and which server.',
  'Cookie `lab.hsts.demoCookie` — the demonstration cookie the HSTS experiment clears.',
  '`fplab.runs.v1` — runs you chose to save in the Defence Lab or Browser Comparison (signal values, findings, the browser’s self-report, hashes; IP addresses and the HSTS identifier only as hashes). Delete them on those pages.',
  'You can delete all of these with your browser’s “clear site data”.',
]

export function AboutPage() {
  return (
    <div className="space-y-10">
      <PageHeader eyebrow="About" title="About Fingerprint Lab">
        <p>
          Fingerprint Lab is an open-source browser privacy research platform. It shows how websites identify browsers without cookies, explains each technique, and tests whether privacy protections hold up. It is meant for education, defensive research and testing your own setup — not for tracking people.
        </p>
      </PageHeader>

      <section id="privacy" className="max-w-3xl space-y-6">
        <h2 className="text-xl font-semibold tracking-tight text-fg">Privacy notice</h2>
        <p className="text-fg-2">A lab that teaches tracking must not become a tracker. These are the rules this software follows.</p>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">What the lab never does</h3>
          <BulletList items={NEVER} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">What leaves your browser</h3>
          <BulletList items={LEAVES} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">What the server keeps, and for how long</h3>
          <BulletList items={SERVER_KEEPS} />
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">What is stored in your browser</h3>
          <BulletList items={BROWSER_KEEPS} />
        </div>
        <p className="text-sm text-muted">These rules describe the software as published. Someone who runs their own copy can change it; check who operates the instance you are using.</p>
      </section>

      <section className="max-w-3xl space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-fg">Responsible use</h2>
        <p className="text-fg-2">Only run the live HSTS and fingerprinting components on browsers you own or with the informed consent of the people using them.</p>
      </section>
    </div>
  )
}
