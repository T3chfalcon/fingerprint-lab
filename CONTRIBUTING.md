# Contributing

Thank you for helping. Fingerprint Lab is a research instrument, so contributions are judged first on whether they keep its results honest.

## Ground rules

1. **Never fabricate.** No invented measurements, browser results, statistics, published values or example outputs. If something cannot be measured, record it as unavailable with a reason (`lib/availability.js`).
2. **Label every result** as Browser-measured, Server-observed, Simulated or Inferred (`lib/sources.js`).
3. **Cite or omit.** A population value (`lib/priors.js`) must come from a source you have read, with the table or page cited. If you cannot verify it, leave the signal “not quantified”.
4. **Privacy first.** No analytics, trackers, external scripts, external fonts or CDNs. Nothing is sent to the server without disclosure, and identifiers only with consent. No new persistent storage without telling the user what is kept and how to delete it.
5. **Plain language** in everything a user reads. Define a technical term the first time it appears.
6. **Do not rank browsers** or claim a protection works from a handful of observations.

## Development setup

See the README (“Run locally”). To test the built app with the production security headers, build the frontend and serve it from the backend:

```bash
cd frontend && npm run build
```

```bash
cd backend && LAB_STATIC_DIR=../frontend/dist .venv/bin/uvicorn app.main:app --port 8001
```

## Before opening a pull request

Run all checks; they must pass with no errors:

```bash
cd backend && .venv/bin/python -m pytest -q
```

```bash
cd frontend && npm test && npm run lint && npm run build
```

If you changed a probe, the scoring, the comparison logic or anything that affects results:

- Add or update unit tests.
- Run the validation script against installed browsers and commit the JSON to `docs/observations/` with a short write-up of what changed:

```bash
node scripts/browser-check.mjs --runs 2
```

- If the probe now measures something different, increase `METHOD_VERSION` in `frontend/src/lib/runs.js`, so older saved runs are flagged instead of compared as equals.
- Update `METHODOLOGY.md` and the in-app Methodology page together.

If you changed what is stored or sent, update `PRIVACY.md` and the experiment’s “What leaves your browser” text.

## Dependencies

Add a dependency only when it is clearly needed, and never one that loads code or fonts from a third-party server at run time.

- **Frontend:** commit the updated `package-lock.json`, and run `npm audit`.
- **Backend:** update the range in `requirements.txt`, install it in a clean virtual environment, regenerate the exact pins in `requirements.lock` (`pip freeze`, runtime packages only), and check them for known vulnerabilities, for example with `pip-audit -r requirements.lock` or the OSV database.

## Commit messages and changelog

Describe what changed and why in plain language. Add user-visible changes to `CHANGELOG.md`.

## Security issues

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
