# JLPT Prep

A personal study tool for the Japanese Language Proficiency Test: kanji, vocabulary and grammar patterns from N5 to
N1, with spaced repetition and real example sentences. It is a static site with no backend, no accounts and no API
keys; progress stays in your browser and can be exported to a file.

Heavily inspired by [kanly](https://github.com/stared/kanly) by Piotr Migdał, whose memory model, question queue and
answer checking are adapted here (MIT).

## Run it

```bash
npm install
```

```bash
npm run dev
```

Other commands:

| Command | What it does |
|---|---|
| `npm run check` | Typecheck, unit tests and production build (what CI runs before deploying) |
| `npm run data` | Rebuild the study data in `public/data` from its sources (run by hand, then commit) |
| `npm run e2e` | End-to-end check against `npm run preview` (needs Playwright) |

Pushing to `main` deploys to GitHub Pages through `.github/workflows/deploy.yml`. In the repository settings, Pages
must have its source set to "GitHub Actions".

## Licence

Code: MIT (see `LICENSE`). Study data under `public/data`: CC BY-SA 4.0, derived from the sources credited in
`DATA-LICENSE.md` and on the app's About page.
