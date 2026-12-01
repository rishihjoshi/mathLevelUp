# Math LevelUp Prep

An offline, installable PWA that helps a 5th grader practice for the **IXL LevelUp Diagnostic for Math**.
Original practice questions aligned to the test's strands and difficulty — **not** real IXL items.

## Two modes
- **Practice** — pick a topic, untimed, instant feedback with a step-by-step explanation and a common-pitfall note.
- **Test** — 3-minute-per-question timer, no feedback until the end, difficulty adapts up/down, then a full review of what was missed plus a *rough* level estimate (not an official IXL score).

## Run locally
```
cd mathLevelUp
python -m http.server 8099     # then open http://localhost:8099
```

## Validate the question bank and run tests
```
node verify.mjs                # schema check + re-computes every numeric answer
node --test tests/app.test.mjs # unit tests: grading, escaping, CSV export, session log
```

## Install on a tablet
PWA install requires HTTPS. Host on **GitHub Pages**, open the URL in Chrome/Safari on the tablet,
then "Add to Home Screen". It then runs fully offline.

## Progress log
Every Practice or Test session is recorded on the device the moment it starts, and each answer is saved
as it happens (so closing the app mid-test keeps the record). Logged per answer: topic, grade tier, question,
her answer, correct answer, right/wrong, seconds taken; per session: score, finished or not, and the estimated
level for tests. **My Progress** on the home screen ranks topics weakest-first with a one-tap "Practice" button.
**Download session log (CSV)** saves a file that opens in Excel / Google Sheets.

The log lives in the tablet browser's storage (last 200 sessions). Clearing the browser's site data deletes it,
so download the CSV now and then if you want a permanent copy.

## Releasing a new version
1. Bump `VERSION` in `service-worker.js` **and** `APP_VERSION` in `app.js` to the same value.
2. Push to `main` (via PR). On her tablet, the next time the app opens online it shows
   **"A new version is ready — Refresh"**; tapping it switches over. Her progress log is kept.

## Files
- `questions.json` — the 126-item question bank (strand + tier tagged, with explanations/pitfalls)
- `verify.mjs` — validator (run before deploy)
- `tests/app.test.mjs` — unit tests for app.js (Node built-in runner, no dependencies)
- `index.html` / `styles.css` / `app.js` — the app
- `manifest.webmanifest` / `service-worker.js` / `icons/` — PWA shell (offline + installable)
- `images/hero.webp` — home-screen hero (optimized from `images/MathLevelUP_HeroImage.jpeg`)
