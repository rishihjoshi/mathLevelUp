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

## Validate the question bank
```
node verify.mjs                # schema check + re-computes every numeric answer
```

## Install on a tablet
PWA install requires HTTPS. Host on **GitHub Pages**, open the URL in Chrome/Safari on the tablet,
then "Add to Home Screen". It then runs fully offline.

## Files
- `questions.json` — the 90-item question bank (strand + tier tagged, with explanations/pitfalls)
- `verify.mjs` — validator (run before deploy)
- `index.html` / `styles.css` / `app.js` — the app
- `manifest.webmanifest` / `service-worker.js` / `icons/` — PWA shell (offline + installable)
