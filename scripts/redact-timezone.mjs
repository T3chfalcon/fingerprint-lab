#!/usr/bin/env node
/**
 * Remove this machine's timezone from observation files before publishing them.
 *
 *   node scripts/redact-timezone.mjs docs/observations/some-file.json [more files…]
 *
 * - The timezone to remove is read from this machine (it is never written into
 *   the repository, not even in this script). Pass --tz <Area/City> to override.
 * - Every occurrence is replaced with "[redacted timezone]".
 * - Saved runs also store SHA-256 digests of signal values. The timezone digest
 *   (sha256("timezone:<value>")) is recomputed from the placeholder, so runs from
 *   the same machine still compare as equal, and the original value cannot be
 *   recovered by trying every timezone.
 * - Timezones reported by a protection (for example Atlantic/Reykjavik under
 *   resistFingerprinting) are standard values and are left alone.
 * - Files are rewritten only if they still parse as JSON afterwards.
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const argv = process.argv.slice(2)
const tzFlag = argv.indexOf('--tz')
const tz = tzFlag >= 0 ? argv[tzFlag + 1] : Intl.DateTimeFormat().resolvedOptions().timeZone
const files = argv.filter((a, i) => a !== '--tz' && !(tzFlag >= 0 && i === tzFlag + 1))
const PLACEHOLDER = '[redacted timezone]'

if (!tz || !files.length) {
  console.error('Usage: node scripts/redact-timezone.mjs [--tz Area/City] file.json …')
  process.exit(2)
}
if (tz === 'UTC' || tz === 'Etc/UTC') {
  console.log('This machine reports UTC, which identifies nothing; no changes made.')
  process.exit(0)
}

const sha = (s) => createHash('sha256').update(s).digest('hex')
const oldDigest = sha(`timezone:${tz}`)
const newDigest = sha(`timezone:${PLACEHOLDER}`)

let failed = false
for (const file of files) {
  const text = await readFile(file, 'utf8')
  const values = text.split(tz).length - 1
  const digests = text.split(oldDigest).length - 1
  if (!values && !digests) {
    console.log(`${file}: nothing to redact`)
    continue
  }
  const out = text.split(oldDigest).join(newDigest).split(tz).join(PLACEHOLDER)
  try {
    JSON.parse(out)
  } catch (e) {
    console.error(`${file}: not rewritten, the result would not be valid JSON (${e.message})`)
    failed = true
    continue
  }
  await writeFile(file, out)
  console.log(`${file}: ${values} value(s) and ${digests} digest(s) redacted`)
}
process.exit(failed ? 1 : 0)
