import { expect, it } from 'vitest'
import { fakeDeck, rng, type Fake } from './fake.ts'
import { Phi, fit, place } from './placement.ts'
import { GRAMMAR, KANJI, KINDS, Q_ASK, Q_BEST, Q_MIN, WORD, lnCard, lnNew, next, owed, standing } from './queue.ts'
import { DAY, MIN, S0, asked, meet, recall, status, type Mem } from './srs.ts'
import { first, mark, review, type Study } from './study.ts'

/** A learner who declared the level `upTo` (2 for N2) for every kind, with nothing answered yet. */
function study(deck: Fake, upTo = 2, more: Partial<Study> = {}): Study {
  const places = KINDS.map(k => place(deck.edge(k, upTo))) as Study['places']
  return {
    deck, cards: Array(deck.n).fill(undefined), places, fits: places.map(fit) as Study['fits'],
    on: [true, true, true], mix: [1, 3, 1], pace: 0, tau: 0, seed: 1, ...more,
  }
}

it('a card comes up as its recall falls to the asking point, and long before that against nothing', () => {
  expect(Q_BEST).toBeGreaterThan(0.15)
  expect(Q_BEST).toBeLessThan(0.25)
  expect(lnCard(0.01, Q_ASK)).toBeCloseTo(lnNew(0.01, 1), 6)          // at its moment: as much as a new item as useful
  expect(lnCard(0.01, 0.005)).toBeLessThan(lnNew(0.01 / 50, 1))       // long before it: not even against one 50 times rarer
  expect(lnCard(1, Q_MIN / 2)).toBeGreaterThan(-Infinity)             // put off by a factor only: it is next that leaves it out
})

it('the weights the queue uses are those written above, from its tables', () => {
  const deck = fakeDeck(), st = study(deck)
  // with one item to choose from, a card wins exactly when its weight is above the new item's
  const c = deck.first[WORD] + 3000, fresh = deck.first[WORD] + 3001
  const p = Phi((st.fits[WORD].mu - deck.x[fresh]) / st.fits[WORD].T)
  for (const days of [1, 3, 6, 10, 20, 40]) {
    st.cards[c] = meet(0, false, true, true, 0.5, 0, 0.25)             // one memory of about 84 days
    const two = deck.two[c]; deck.two[c] = 0
    const q = 1 - recall(st.cards[c]!.m, days * DAY)
    const wins = lnCard(deck.use[c], q) > lnNew(deck.use[fresh], 1 - p)
    expect(next(st, days * DAY, { only: i => i === c || i === fresh })?.i, `after ${days} days`).toBe(q < Q_MIN ? fresh : wins ? c : fresh)
    deck.two[c] = two
  }
})

it('at N2 the first questions are near the edge of N2 and in N1, never about what is far below', () => {
  const deck = fakeDeck()
  const st = study(deck)
  const levels: number[] = []
  let now = 0
  for (let i = 0; i < 300; i++) {
    const a = next(st, now)!
    expect(a).toBeDefined()
    if (a.kind === 'new') { levels.push(deck.level[a.i]); first(st, a.i, { meaning: true, other: true }, now, 0.5) }
    else review(st, a, { meaning: true, other: true }, now)
    now += 8000
  }
  expect(levels.filter(l => l >= 4).length).toBe(0)                    // N5, N4: never
  expect(levels.filter(l => l === 3).length).toBeLessThan(levels.length * 0.1)
  expect(levels.filter(l => l <= 2).length).toBeGreaterThan(levels.length * 0.9)
  // and each right answer moved the level up: more is assumed known than before
  expect(st.fits[WORD].mu).toBeGreaterThan(deck.edge(WORD, 2))
})

it('does not ask again what was just answered right: who knows everything shown runs out of questions, not into a loop', () => {
  const deck = fakeDeck()
  const st = study(deck)
  let now = 0, last = -1
  for (let i = 0; i < 200; i++) {
    const a = next(st, now)
    if (!a) break
    expect(a.i).not.toBe(last)
    last = a.i
    if (a.kind === 'new') first(st, a.i, { meaning: true, other: true }, now, 0.5)
    else review(st, a, { meaning: true, other: true }, now)
    now += 8000
  }
  const known = st.cards.findIndex(c => c)
  expect(next(st, now, { fresh: false, only: i => i === known })).toBeUndefined()   // surely remembered: not asked
  expect(next(st, now + 400 * DAY, { fresh: false, only: i => i === known })).toMatchObject({ i: known, kind: 'review' })
})

it('a new word is preceded by the kanji in it that are likely new, and not by those likely known', () => {
  const deck = fakeDeck()
  const st = study(deck)
  // an N1 word with an N1 kanji and an easier one
  const w = deck.parts.findIndex((p, i) => p && deck.level[i] === 1 && p.some(k => deck.level[k] === 1 && deck.x[k] > st.fits[KANJI].mu + 300)
    && p.some(k => deck.level[k] >= 4))
  expect(w).toBeGreaterThan(0)
  const hard = deck.parts[w]!.filter(k => deck.x[k] > st.fits[KANJI].mu)
  const only = (i: number) => i === w || deck.parts[w]!.includes(i)
  const asked: number[] = []
  let now = 0
  for (let i = 0; i < 6; i++) {
    const a = next(st, now, { only })
    if (!a || a.kind !== 'new') break
    asked.push(a.i)
    first(st, a.i, { meaning: false, other: false }, now, 0.5)
    now += 8000
  }
  expect(asked).toEqual([...hard, w])
  // with kanji switched off the word comes alone
  const alone = study(deck, 2, { on: [false, true, true] })
  expect(next(alone, 0, { only })).toEqual({ i: w, kind: 'new' })
})

it('a known kanji is asked through a known word that has it, and a word read right credits its known kanji', () => {
  const deck = fakeDeck()
  const st = study(deck)
  const w = deck.parts.findIndex(p => p && p.length === 2)
  const [a, b] = deck.parts[w]!
  for (const i of [a, b, w]) st.cards[i] = meet(0, true, true, true, 0.5, 1 / 16, 0.5)   // each known for about three months
  const only = (i: number) => i === a
  const turn = next(st, 20 * DAY, { fresh: false, only })
  expect(turn).toEqual({ i: a, kind: 'review', via: w })
  // all right: the kanji asked for and the word both gain, and so does the other kanji in the word
  const before = [a, b, w].map(i => st.cards[i]!.r!.s)
  expect(review(st, turn!, { meaning: true, other: true }, 20 * DAY).sort()).toEqual([a, b, w].sort())
  for (const [j, i] of [a, b, w].entries()) expect(st.cards[i]!.r!.s).toBeGreaterThan(before[j])
  expect([st.cards[a]!.n, st.cards[b]!.n, st.cards[w]!.n]).toEqual([2, 1, 2])            // credit is not a question
  // a miss counts against the word alone; the kanji is then asked by itself, the word being known no more
  const later = 60 * DAY, again = next(st, later, { fresh: false, only })!
  expect(again.via).toBe(w)
  const kanji = st.cards[a]
  review(st, again, { meaning: true, other: false }, later)
  expect(st.cards[a]).toBe(kanji)
  expect(status(st.cards[w])).toBe('learning')
  expect(next(st, later + MIN, { fresh: false, only })).toEqual({ i: a, kind: 'review' })
})

it('what the learner says outright makes a card, and moves the level only for what the app had asked', () => {
  const deck = fakeDeck()
  const st = study(deck)
  const easy = deck.first[WORD] + 5, mu = st.fits[WORD].mu
  expect(standing(st, easy)).toBe('assumed')
  mark(st, easy, false, 0, 0.5)                                       // an N5 word not known: a hole far below the level
  expect(standing(st, easy)).toBe('learning')
  expect(next(st, 5 * MIN, { fresh: false })).toEqual({ i: easy, kind: 'review' })
  const hard = deck.first[WORD + 1] - 5
  expect(standing(st, hard)).toBe('new')
  mark(st, hard, true, 0, 0.5)
  expect(standing(st, hard)).toBe('known')
  expect(st.cards[hard]!.m.s).toBeGreaterThan(1000)
  // items the learner chose say nothing of the rest: the hardest marked as known, and nothing else is taken as known for it
  expect(st.fits[WORD].mu).toBe(mu)
  expect(standing(st, hard - 1)).toBe('new')
  // one the app had put before them does
  mark(st, easy + 1, false, 0, 0.5, true)
  expect(st.fits[WORD].mu).toBeLessThan(mu)
})

it('more new items with a faster pace, fewer with a slower one; a kind switched off is not asked', () => {
  const deck = fakeDeck()
  const fresh = (pace: number) => {
    const st = study(deck, 2, { pace })
    let now = 0, made = 0
    const rand = rng(5)
    for (let i = 0; i < 400; i++) {
      const a = next(st, now)!
      const ok = rand() < 0.6
      if (a.kind === 'new') { made++; first(st, a.i, { meaning: ok, other: ok }, now, rand()) }
      else review(st, a, { meaning: ok, other: ok }, now)
      now += 8000
    }
    return made
  }
  const [slow, even, fast] = [-1.5, 0, 1.5].map(fresh)
  expect(slow).toBeLessThan(even)
  expect(even).toBeLessThan(fast)
  const st = study(deck, 2, { on: [true, true, false] })
  let now = 0
  for (let i = 0; i < 100; i++) {
    const a = next(st, now)!
    expect(deck.kind[a.i]).not.toBe(GRAMMAR)
    if (a.kind === 'new') first(st, a.i, { meaning: false, other: false }, now, 0.5)
    else review(st, a, { meaning: true, other: true }, now)
    now += 8000
  }
})

/** A learner whose knowledge ends, for each kind, about where N2 does (blurred by `blur`), and whose memory is the
 * one of srs.ts. `perDay` questions a day of 8 s each, none on the days in `away`; at least one question in `every`
 * is new (0: by weight alone).
 * A first quiz is two questions among four choices each, or one: right if known (a slip aside); what is not known
 * is said to be so four times in five, and guessed at otherwise. */
function simulate(days: number, perDay: number, away: [number, number], every = 10, blur = 250, seed = 11) {
  const deck = fakeDeck(), st = study(deck), rand = rng(seed)
  const knew = new Uint8Array(deck.n), truth: (Mem | undefined)[] = Array(deck.n).fill(undefined)
  for (let i = 0; i < deck.n; i++) knew[i] = rand() < Phi((deck.edge(deck.kind[i], 2) - deck.x[i]) / blur) ? 1 : 0
  const day = { questions: 0, fresh: 0, learned: 0, old: 0 }
  const log: (typeof day & { cards: number; made: number[] })[] = []
  let total = 0, old = 0, wrong = 0, reviews = 0, slowest = 0, since = 0
  for (let d = 0; d < days; d++) {
    let now = d * DAY + 8 * 60 * MIN
    const today = { ...day, cards: 0, made: [0, 0, 0] }
    if (d < away[0] || d >= away[1]) for (let q = 0; q < perDay; q++) {
      const t0 = performance.now(), a = next(st, now, { owed: owed(since, every) })
      slowest = Math.max(slowest, performance.now() - t0)
      if (!a) break
      total++; today.questions++
      const about = a.via ?? a.i
      if (knew[a.i]) { old++; today.old++ }
      since = a.kind === 'new' ? 0 : since + 1
      if (a.kind === 'new') {
        today.fresh++; today.made[deck.kind[a.i]]++
        if (!knew[a.i]) today.learned++
        // what is not known is mostly said to be so ("don't know"); one time in five it is guessed at
        const guessing = rand() < 0.2, right = () => knew[a.i] ? rand() > 0.03 : guessing && rand() < 0.25
        first(st, a.i, { meaning: right(), other: right() }, now, rand())
        truth[a.i] = { s: knew[a.i] ? 3000 : S0, t: now }
      } else {
        const ok = rand() < recall(truth[about]!, now) && (a.via === undefined || rand() < recall(truth[a.i]!, now))
        reviews++; if (!ok) wrong++
        for (const i of review(st, a, { meaning: ok, other: ok }, now)) truth[i] = asked(truth[i]!, i === about ? ok : true, now)
      }
      now += 8000
    }
    today.cards = st.cards.filter(c => c).length
    log.push(today)
  }
  return { deck, st, knew, log, total, old: old / total, wrong: wrong / Math.max(1, reviews), slowest }
}

it('an N2 learner over 180 days: N1 keeps coming, little is asked that was known, no kind is left out', () => {
  const days = 180, r = simulate(days, 150, [60, 74])
  const sum = (from: number, to: number, f: (d: typeof r.log[number]) => number) => r.log.slice(from, to).reduce((a, d) => a + f(d), 0)
  const row = (name: string, from: number, to: number) => console.log(
    `  ${name.padEnd(22)} questions ${String(sum(from, to, d => d.questions)).padStart(5)}  new ${String(sum(from, to, d => d.fresh)).padStart(4)}`
    + `  of them not known before ${String(sum(from, to, d => d.learned)).padStart(4)}  about what was known ${String(sum(from, to, d => d.old)).padStart(4)}`
    + `  new by kind ${KINDS.map(k => sum(from, to, d => d.made[k])).join('/')}`)
  console.log(`N2 learner, 150 questions a day, away days 60-73: ${r.total} questions, ${(r.old * 100).toFixed(1)}% about what was known before,`
    + ` ${(r.wrong * 100).toFixed(1)}% of reviews missed, cards ${r.log[days - 1].cards}, slowest choice ${r.slowest.toFixed(2)} ms`)
  row('days 0-29', 0, 30); row('days 30-59', 30, 60); row('day 74 (back)', 74, 75); row('days 74-76', 74, 77); row('days 77-103', 77, 104); row('days 150-179', 150, 180)
  console.log(`  level fitted (kanji/words/grammar) ${r.st.fits.map(f => `${f.mu.toFixed(0)}±${f.T.toFixed(0)}`).join('  ')}`
    + `   true edges ${KINDS.map(k => r.deck.edge(k, 2).toFixed(0)).join('  ')} ±250`)

  expect(r.old).toBeLessThan(0.15)                                     // little time on what was already known
  expect(r.wrong).toBeLessThan(0.25)
  // new material keeps coming: in the last month still a good part of the first month's
  expect(sum(150, 180, d => d.learned)).toBeGreaterThan(0.3 * sum(0, 30, d => d.learned))
  for (const k of KINDS) expect(sum(150, 180, d => d.made[k]), `kind ${k}`).toBeGreaterThan(10)
  // back after two weeks away: reviews come first, yet within three days new items are back
  expect(sum(74, 77, d => d.fresh)).toBeGreaterThan(0.25 * sum(57, 60, d => d.fresh))
  // the level found is near the true one for each kind
  for (const k of KINDS) expect(Math.abs(r.st.fits[k].mu - r.deck.edge(k, 2)), `edge of kind ${k}`).toBeLessThan(250)
})

it('choosing the next question among 12,000 cards takes a few milliseconds', () => {
  const deck = fakeDeck(), st = study(deck), rand = rng(2)
  for (let i = 0; i < deck.n; i++) st.cards[i] = meet(-rand() * 300 * DAY, !!deck.two[i], true, rand() < 0.9, rand(), 1 / 16, rand())
  expect(st.cards.filter(c => c).length).toBeGreaterThan(10_000)
  const some = study(deck)                                             // and with no cards: every item weighed as new
  for (const s of [st, some]) {
    next(s, 0)
    const t0 = performance.now()
    for (let i = 0; i < 50; i++) next(s, i * 8000)
    expect((performance.now() - t0) / 50).toBeLessThan(5)
  }
})
