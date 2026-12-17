// The first test is adapted from kanly's src/memory.test.ts (MIT, Copyright (c) 2026 Piotr Migdał).
import { expect, it } from 'vitest'
import { B, CONFIRMED, DAY, MIN, RELEARNED, S0, S1, SHAKY, answer, asked, credit, found, held, lapse, meet, missedFor, recall, status, type Mem } from './srs.ts'

it('a memory lasts longer after each recall, the more the nearer it was to forgotten', () => {
  const c: Mem = { s: S0, t: 0 }
  expect(recall(c, 0)).toBe(1)
  expect(recall(c, 10 * MIN)).toBeCloseTo(Math.exp(-1), 6)
  expect(asked(c, true, 1000).s).toBeLessThan(0.1)          // asked again at once: nothing shown, no day's memory
  const day = asked(c, true, 3 * MIN)
  expect(day.s).toBe(S1)                                     // the first recall after a wait: days
  const late = asked(day, true, 3 * MIN + DAY), soon = asked(day, true, 3 * MIN + DAY / 10)
  expect(late.s).toBeCloseTo(S1 * (1 + B * (1 - Math.exp(-1 / S1))), 6)  // the lower the chance it was recalled at, the more it gains
  expect(soon.s).toBeLessThan(late.s)
  expect(asked(late, false, 3 * MIN + 2 * DAY).s).toBe(RELEARNED)  // forgotten: to be asked again within minutes
  expect(asked(c, false, MIN).s).toBe(S0)
})

it('what the first quiz found known lasts the longer the surer the level was, and a likely guess only days', () => {
  expect(found(0.99, 1 / 16)).toBeGreaterThan(3 * 365)       // surely known: years, so it does not come back within months
  expect(found(0.5, 1 / 16)).toBeGreaterThan(120)            // at the edge: about half a year
  expect(found(0.5, 1 / 16)).toBeLessThan(240)
  expect(found(0.1, 1 / 4)).toBeLessThan(10)                 // one question, far above the level: likely a guess
  expect(found(0.1, 1 / 16)).toBeGreaterThan(found(0.1, 1 / 4))
  expect(found(1, 0)).toBeCloseTo(1800, 0)                   // said outright to be known
  for (const g of [0, 1 / 16, 1 / 4]) for (let p = 0.05; p < 1; p += 0.05) expect(found(p + 0.05, g)).toBeGreaterThan(found(p, g))
})

it('remembers the meaning and the reading apart, each moved by its own answer', () => {
  // the first quiz: the meaning known, the reading not
  let c = meet(0, true, true, false, 0.5, 1 / 16, 0.5)
  expect([status(c, 'm'), status(c, 'r'), status(c)]).toEqual(['known', 'learning', 'learning'])
  expect([c.k0, c.n, c.l, c.x]).toEqual([1, 1, 1, 0])
  expect(held(c, 10 * MIN)).toBeCloseTo(2 / 3 * recall(c.m, 10 * MIN) + Math.exp(-1) / 3, 6)
  // asked then: the reading right gains days, the meaning, asked far too early to show anything, stays as it was
  const m0 = c.m.s
  c = answer(c, true, true, 10 * MIN)
  expect(c.r!.s).toBe(S1)
  expect(c.m.s / m0).toBeCloseTo(1, 2)
  expect(status(c)).toBe('known')
  expect(c.x).toBeUndefined()
  // the meaning missed: that memory alone falls back
  const missed = answer(c, false, true, 10 * MIN + DAY)
  expect([status(missed, 'm'), status(missed, 'r')]).toEqual(['learning', 'known'])
  expect([missed.l, missed.x]).toEqual([2, 10 * MIN + DAY])
  // missed again an hour later: the run of misses began at the first of them
  const again = answer(missed, false, true, 10 * MIN + DAY + 60 * MIN)
  expect(missedFor(again)).toBe(60 * MIN)
  expect(missedFor(answer(again, true, true, 10 * MIN + 2 * DAY))).toBe(0)
  // an item with one memory has no second to answer for
  const one = answer(meet(0, false, false, false, 0, 1 / 4, 0), true, false, 10 * MIN)
  expect(one.r).toBeUndefined()
  expect(status(one)).toBe('known')
  expect(one.l).toBe(1)
})

it('known at the first quiz and again days later: known all along, and not asked again for months', () => {
  const guess = meet(0, true, true, true, 0.1, 1 / 4, 0.5)   // far above the level, both right: a month, in case it was a guess
  expect(guess.m.s).toBeLessThan(60)
  const again = answer(guess, true, true, 3 * DAY)
  expect(again.m.s).toBeGreaterThanOrEqual(CONFIRMED * 0.75)
  expect(again.r!.s).toBe(again.m.s)
  expect(answer(guess, true, true, 3 * DAY)).toEqual(again)  // the same answer, the same card
  // not for an answer within the day (it may be remembered from the quiz), a miss, or a card that was not all known
  expect(answer(guess, true, true, DAY / 2).m.s).toBeLessThan(100)
  expect(answer(guess, true, false, 3 * DAY).m.s).toBeLessThan(100)
  const half = meet(0, true, true, false, 0.1, 1 / 4, 0.5)
  expect(answer(answer(half, true, true, 10 * MIN), true, true, 3 * DAY).m.s).toBeLessThan(100)
  // nor a second time: from then on the memory grows by its recalls
  const third = answer(again, true, true, 60 * DAY)
  expect(third.m.s).toBeGreaterThan(again.m.s)
  expect(third.m.s).toBeLessThan(again.m.s * 3)
})

it('credit moves a memory as a right answer does, counts no question, and cannot be piled up', () => {
  const c = meet(0, true, true, true, 0.5, 1 / 16, 0.5)
  const later = credit(c, 'r', 30 * DAY)
  expect(later.r!.s).toBeGreaterThan(c.r!.s)
  expect(later.m).toEqual(c.m)
  expect(later.n).toBe(c.n)
  const twice = credit(credit(later, 'r', 30 * DAY), 'r', 30 * DAY)
  expect(twice.r!.s).toBe(later.r!.s)
  // sent back to be learned: that memory alone
  const back = lapse(later, 'r', 31 * DAY)
  expect(status(back, 'r')).toBe('learning')
  expect(status(back, 'm')).toBe('known')
})

it('a right answer known only from the choices leaves the memory as it was, and a day after a wait', () => {
  const learned: Mem = { s: S0, t: 0 }
  expect(asked(learned, true, 3 * MIN, true).s).toBe(SHAKY)               // a day, where a recall makes days
  expect(SHAKY).toBeLessThan(S1)
  expect(asked(learned, true, 1000, true).s).toBeLessThan(asked(learned, true, 1000).s)  // asked again at once: little shown
  expect(asked(learned, true, 1000, true).s).toBeLessThan(0.02)
  const old: Mem = { s: 200, t: 0 }
  expect(asked(old, true, 30 * DAY, true)).toEqual({ s: 200, t: 30 * DAY })  // asked again after the same wait, not a longer one
  expect(asked(old, true, 30 * DAY).s).toBeGreaterThan(400)
  // late, it was all but forgotten: a recall gains much, a choice recognised nothing
  const late = asked({ s: 10, t: 0 }, true, 60 * DAY, true)
  expect(late.s).toBe(10)
  expect(asked({ s: 10, t: 0 }, true, 60 * DAY).s).toBeGreaterThan(100)
})

it('a first quiz known only from the choices: a day\'s memory, and never taken as known all along', () => {
  const easy = meet(0, true, true, true, 0.5, 1 / 16, 0.5), medium = meet(0, true, true, true, 0.5, 1 / 16, 0.5, true)
  expect(easy.m.s).toBeGreaterThan(100)
  expect([medium.m.s, medium.r!.s]).toEqual([SHAKY * 1.25, SHAKY * 1.25])  // spread as any memory found
  expect([medium.k0, medium.l, status(medium)]).toEqual([7, 0, 'known'])
  expect(meet(0, false, true, false, 0.5, 1 / 4, 0.5, true).k0).toBe(5)
  expect(meet(0, true, false, false, 0.5, 1 / 16, 0.5, true).k0).toBe(0)  // nothing right, nothing graded
  // right again days later, easily: it grows by that recall, and is not put off for years
  const again = answer(medium, true, true, 3 * DAY)
  expect(again.m.s).toBeGreaterThan(medium.m.s * 5)
  expect(again.m.s).toBeLessThan(100)
  // nor is a first quiz known outright, when the next answer was known only from the choices
  const guess = meet(0, true, true, true, 0.1, 1 / 4, 0.5)
  expect(answer(guess, true, true, 3 * DAY).m.s).toBeGreaterThanOrEqual(CONFIRMED * 0.75)
  expect(answer(guess, true, true, 3 * DAY, true).m.s).toBe(guess.m.s)
})
