# JLPT Prep

A personal study tool for the Japanese Language Proficiency Test: kanji, vocabulary and grammar patterns from N5 to
N1, with spaced repetition and real example sentences. It is a static site with no backend, no accounts and no API
keys; progress stays in your browser and can be exported to a file.

Heavily inspired by [kanly](https://github.com/stared/kanly) by Piotr Migdał, whose memory model, question queue and
answer checking are adapted here (MIT).

## What it does

- **Learn**: an endless stream of questions with no due dates. Each is the one most worth asking now: something
  about to be forgotten, or the most useful thing not yet met. What lies well below your level is taken as known.
- Kanji and words are asked by choice among four while new, and by typing reading and meaning once known. Grammar
  patterns are asked by filling a blank in a real sentence where there are enough of those, then by meaning. As in
  the test, every choice is in the form the blank needs: where the sentence has に限る as に限って, or かねる as
  かねました, the other choices are inflected the same way.
- After a right answer, with its card in view, say how well you knew it. **Easy** (Enter): you knew it, and the
  answer counts as given. **Medium** (M): you knew it only from the choices. That is not recall, so its memory does
  not grow: it comes back after the same wait as last time, or within the day if it is new or still being learned.
  It still counts as known for your level, as the test asks by choices too. **Hard** (H): you guessed. It counts as
  missed, and is learned again. Each button says when the item would come back.
- Every card shows real example sentences (Tatoeba), with furigana over the kanji you have not learned; kanji
  cards have stroke order and components. Formal grammar that Tatoeba rarely uses also draws on Japanese
  Wikipedia articles translated by NICT. A bad example can be flagged, an item hidden, a note added.
- **Browse** every item by kind, level and standing, search by kanji, kana, romaji or English, and mark what you
  know. If you doubt that a level is as known as the app takes it to be, Browse offers a check: 20 questions
  drawn evenly from it, which the level estimate then learns from. **Stats** shows the days' questions and where
  every kind and level stands.
- **Star** any kanji, word or pattern on its card (☆, or the S key after an answer). What is starred is one list
  under Browse, the last starred first, and can be gone through as questions, 20 at a time. Stars do not change
  what the app asks otherwise, and travel in the backup file.
- **Flashcards**: a pile of your own, kept apart from Learn. A card shows a kanji, word or pattern alone; flipped,
  it shows the whole card. Keep it in the pile, see it again a few cards on, or take it out once you know it. Put
  any item in from its card (+ Flashcards, or the F key after an answer), or ask for a batch of suggestions: as many
  kanji, words and grammar patterns as you set (5, 10 and 5 to start, apart from what Learn studies). Of each kind,
  half are what Learn would teach next, a quarter what lies just below your level, a quarter what Learn finds hard
  for you. Uncheck what is too easy and put in the rest; what was left out or taken out is not suggested again for
  three months. Nothing done with flashcards changes what Learn asks.
- Works offline once opened, and installs to a phone's home screen. Progress is exported to and imported from one
  file (Settings), which is also how a phone and a computer are brought together.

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
| `npm run data` | Rebuild the study data in `data/built` from its sources (run by hand, then commit) |
| `npm run e2e` | End-to-end check against `npm run preview` (needs Playwright) |

Pushing to `main` deploys to GitHub Pages through `.github/workflows/deploy.yml`. In the repository settings, Pages
must have its source set to "GitHub Actions".

## Licence

Code: MIT (see `LICENSE`). Study data under `data/built`: CC BY-SA 4.0, derived from the sources credited in
`DATA-LICENSE.md` and on the app's About page.
