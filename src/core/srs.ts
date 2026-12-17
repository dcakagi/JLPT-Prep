// Adapted from kanly's src/srs.ts (https://github.com/stared/kanly), MIT, Copyright (c) 2026 Piotr Migdał.

export const MIN = 60_000
export const DAY = 86_400_000

/*
Memory, kept as a chance, not as a schedule.

A memory has a time s (in days) and the moment t it was last asked. An item's card has one or two: of its meaning
(m) and, where there is something else to know, of that (r): the reading of a kanji or of a word, the usage of a
grammar pattern. The chance a memory still holds is

  p = exp(−(now − t) / s)

and an answer moves the s of what it was about:

  right, at recall chance p:   s → s (1 + B (1 − p))    what was nearly forgotten and still recalled gains the most.
                               The first recall after a wait makes a memory of minutes one of days (S1 = 3)
  wrong:                       s → s · LAPSE            relearned, so weaker but not from nothing: between S0 and
                               RELEARNED, half an hour, so that it is asked again minutes later, in the same
                               sitting, and has to be recalled then to count as known once more

What is just learned starts at S0, ten minutes. What the first quiz found known starts at weeks to years: the
longer the surer the level was that it would be known (see meet). There are no due dates and no steps: what is
asked next, new or old, is chosen in queue.ts from these chances.

A right answer can be graded by the learner once they have seen the card (Grade): known outright, known only from
the choices, or guessed. Only the first is a recall; the other two move the memory less, or back.
*/
export const S0 = 10 / 1440
export const S1 = 3
export const B = 15
export const LAPSE = 0.1
/** The longest memory left by a miss. kanly leaves up to half a day, which is asked again an hour later: right for
 * someone who studies through the day. In one short sitting a day the hour never comes, and the next day the card
 * is surely forgotten and missed a second time for nothing. Half an hour is asked again after two minutes. */
export const RELEARNED = 30 / 1440

/** What a right answer known only from the choices leaves at least, after a wait: a day, where a recall leaves S1.
 * A third, as with the "hard" of other schedulers (FSRS starts such an answer at 1.2 days, a recall at 3.2). */
export const SHAKY = 1

/** How well a right answer was known, as the learner says once they have seen the card.
 * easy: known outright, recalled. The answer counts as it was judged.
 * medium: known only from the choices, by recognising it among them (or, typed, unsure of it): that is no recall,
 *   so the memory does not grow: it is asked again after the same wait as last time, not a longer one. After a
 *   wait, one of minutes becomes one of a day (SHAKY). As known for the level: the test, too, asks by choices.
 * hard: a guess that happened to be right: not known, and in every way as if missed. */
export type Grade = 'easy' | 'medium' | 'hard'

export type Mem = { s: number; t: number }
export type Aspect = 'm' | 'r'

/** What is kept of one item.
 * n: questions asked about it; l: of them, missed; k0: what the first quiz found (bit 1 the meaning right, bit 2
 * the reading or usage right, bit 4 known only from the choices: graded medium), which is all the level estimate
 * needs to be rebuilt from cards alone;
 * g: the chance that first quiz was all right by guessing; c: when the card was made;
 * x: when the current run of misses began (unset after a right answer). */
export type Card = { m: Mem; r?: Mem; n: number; l: number; k0: number; g: number; c: number; x?: number }

/** The chance a memory still holds. */
export const recall = (m: Mem, now: number) => Math.exp(-Math.max(0, now - m.t) / (m.s * DAY))

/** How much of a card is held, the meaning counting twice the other memory: what its turn comes by. By the weaker
 * of the two, a reading never right would bring a card back every minute however well its meaning was known. */
export const MEANING = 2 / 3
export const held = (c: Card, now: number, meaning = MEANING) =>
  c.r ? meaning * recall(c.m, now) + (1 - meaning) * recall(c.r, now) : recall(c.m, now)

/** When a card was last asked. */
export const lastAsked = (c: Card) => Math.max(c.m.t, c.r?.t ?? 0)

/** For how long a card has been missed, question after question with none wholly right between, in one sitting:
 * a miss more than RUN_GAP after the question before it begins a new run. The queue puts a card off for about as
 * long as it has been missed for (queue.ts, SPACING), which stops a card that will not stick from being drilled
 * every minute. Without the gap, a card met at the end of one day and missed at the start of the next would count
 * as missed for a day and be put off for days, to be missed again: forgotten is not the same as not sticking. */
export const RUN_GAP = 60 * MIN
export const missedFor = (c: Card) => c.x === undefined ? 0 : Math.max(0, lastAsked(c) - c.x)

/** A memory after an answer. shaky: right, but known only from the choices (Grade, medium). */
export function asked(m: Mem, ok: boolean, now: number, shaky = false): Mem {
  const q = 1 - recall(m, now)
  if (!ok) return { s: Math.max(S0, Math.min(RELEARNED, m.s * LAPSE)), t: now }
  // a day's memory only for a recall after some wait: one asked again at once has shown nothing
  const waited = Math.min(1, q / 0.1)
  if (shaky) return { s: Math.max(m.s, SHAKY * waited), t: now }
  return { s: Math.max(m.s * (1 + B * q), S1 * waited), t: now }
}

/** How long a memory found at the first quiz is taken to last, in days, before the spread.
 *
 * p is the chance the level gave that the item was known, g the chance of answering right by guessing. A right
 * answer on what was surely known says little new, and the memory is old: years. One near the edge of what is
 * known is likely known but perhaps not for long: half a year, so it is asked once more within a few weeks, then
 * typed, not chosen. One far above the level may be a guess: with chance P = p / (p + (1 − p) g) it was known,
 * and what was guessed is asked again within days.
 *
 * The long times matter: a memory is asked again once 7% of it is lost, 0.073 s later. At a month or two, as for a
 * learner who starts from nothing, every item found known is back within the week. Simulated for a learner at N2
 * (queue.test.ts), that put one question in six on what had been known all along. */
export const KNOWN_MIN = 120, KNOWN_SPAN = 15, GUESSED = 2
export function found(p: number, g: number): number {
  const known = KNOWN_MIN * KNOWN_SPAN ** (p * p)
  const sure = p / (p + (1 - p) * g || 1)
  return Math.exp(sure * Math.log(known) + (1 - sure) * Math.log(GUESSED))
}

/** An item seen for the first time, after its first quiz. What the quiz found known gets a long memory (found),
 * spread at random, as nothing says how long ago it was learned: hundreds known on one day then do not all come
 * back on another. What was known only from the choices (shaky) gets a day's, spread the same way. The rest is
 * ten minutes old.
 *
 * g1 is the chance of guessing one question right (1/4 among four choices, 0 when the learner said it outright).
 * With two memories each is asked by its own question: both right is a guess with chance g1², one of them right
 * with g1, so a single right answer far above the level is trusted little. `rnd` is a number in [0, 1). */
export function meet(now: number, hasR: boolean, meaning: boolean, other: boolean, p: number, g1: number, rnd: number, shaky = false): Card {
  const ok = meaning && (other || !hasR), some = meaning || (hasR && other)
  const before = (shaky ? SHAKY : found(p, hasR && ok ? g1 * g1 : g1)) * (0.75 + rnd)
  const mem = (knew: boolean): Mem => ({ s: knew ? before : S0, t: now })
  return {
    m: mem(meaning), ...(hasR && { r: mem(other) }),
    n: 1, l: ok ? 0 : 1, k0: (meaning ? 1 : 0) | (hasR && other ? 2 : 0) | (shaky && some ? 4 : 0), g: hasR ? g1 * g1 : g1, c: now,
    ...(!ok && { x: now }),
  }
}

/** What is known at the first quiz and again at the next question, a day or more later, was known all along: one
 * right quiz may be a guess, two are not (1 in 256 by guessing alone, and what was learned from the first quiz's
 * answer does not last days). Its memory is then at least this long, in days, before the spread: it is asked a
 * third time after months, not weeks. Without this, each of the thousands of items a learner at N2 already knows
 * near and above the edge of the level is asked five times in its first two months.
 * Not for what either answer was known by only from the choices: the learner has said it was not known all along. */
export const CONFIRMED = 730

/** After a question about a card: each memory moves by its own answer. shaky: what was right was known only from
 * the choices (Grade, medium). */
export function answer(c: Card, meaning: boolean, other: boolean, now: number, shaky = false): Card {
  const ok = meaning && (other || !c.r)
  const { x, ...rest } = c
  const all = c.r ? 3 : 1
  // the spread is fixed by when the card was made, so that the same answer gives the same card
  const least = ok && !shaky && c.n === 1 && c.k0 === all && now - c.c >= DAY ? CONFIRMED * (0.75 + ((Math.imul(c.c | 0, 2654435761) >>> 0) / 2 ** 32)) : 0
  const moved = (m: Mem, right: boolean): Mem => { const a = asked(m, right, now, shaky); return a.s < least ? { s: least, t: now } : a }
  return {
    ...rest, m: moved(c.m, meaning), ...(c.r && { r: moved(c.r, other) }),
    n: c.n + 1, l: c.l + (ok ? 0 : 1),
    ...(!ok && { x: x !== undefined && now - lastAsked(c) <= RUN_GAP ? x : now }),
  }
}

/** A recall shown elsewhere: a word read right shows the readings of its kanji were recalled. The memory moves as
 * by a right answer, and nothing is counted as a question. At full recall this changes nothing, so credit cannot
 * be piled up. */
export function credit(c: Card, of: Aspect, now: number): Card {
  if (of === 'r') return c.r ? { ...c, r: asked(c.r, true, now) } : c
  return { ...c, m: asked(c.m, true, now) }
}

/** Sent back to be learned again: the memory asked for falls as by a wrong answer. */
export function lapse(c: Card, of: Aspect, now: number): Card {
  if (of === 'r' && !c.r) return c
  return { ...c, [of]: asked(c[of]!, false, now), l: c.l + 1, x: c.x ?? now }
}

export type Status = 'new' | 'learning' | 'known'
/** Learning while a memory is shorter than a day, known from then on: of one aspect, or of the weaker of the two. */
export function status(c: Card | undefined, of?: Aspect): Status {
  if (!c) return 'new'
  const mems = of ? [c[of] ?? c.m] : [c.m, c.r ?? c.m]
  return mems.every(m => m.s >= 1) ? 'known' : 'learning'
}
