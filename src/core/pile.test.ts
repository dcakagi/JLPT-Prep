import { expect, it } from 'vitest'
import { fakeDeck, rng, type Fake } from './fake.ts'
import { AWAY, BATCH, SURE, cleanPile, flip, free, isIn, later, order, suggest, type Place } from './pile.ts'
import { fit, pKnown, place } from './placement.ts'
import { GRAMMAR, KINDS, next, type Sched } from './queue.ts'
import { DAY, MIN, meet, status, type Card } from './srs.ts'

/** A learner who declared N2 for every kind, with nothing answered yet. */
function sched(more: Partial<Omit<Sched, 'deck'>> = {}): Sched & { deck: Fake } {
  const deck = fakeDeck(), places = KINDS.map(k => place(deck.edge(k, 2)))
  return { deck, cards: Array(deck.n).fill(undefined), fits: places.map(fit) as Sched['fits'], on: [true, true, true], mix: [1, 4, 2], pace: 0, tau: 0, seed: 1, ...more }
}
const p = (st: Sched, i: number) => pKnown(st.deck.x[i], st.fits[st.deck.kind[i]])
const kinds = (st: Sched, list: number[]) => KINDS.map(k => list.filter(i => st.deck.kind[i] === k).length)
/** A card missed twice, and so hard in Learn, though known for now. */
const missed = (t: number): Card => ({ m: { s: 5, t }, r: { s: 5, t }, n: 4, l: 2, k0: 0, g: 1 / 16, c: t })

it('a batch is half what Learn would bring in next, a quarter what lies just below the level, a quarter what Learn finds hard', () => {
  const st = sched(), now = 30 * DAY
  // cards: some hard (missed twice, or being learned), and some known well, which are not suggested
  const edge = (k: number) => st.deck.first[k] + Math.round((st.deck.first[k + 1] - st.deck.first[k]) * 0.5)
  for (const k of KINDS) for (let j = 0; j < 6; j++) {
    st.cards[edge(k) + j] = j < 2 ? missed(now - DAY) : j < 4 ? meet(now - MIN, !!st.deck.two[edge(k) + j], false, false, 0.5, 1 / 16, 0.5) : meet(now - 5 * DAY, !!st.deck.two[edge(k) + j], true, true, 0.5, 1 / 16, 0.5)
  }
  const batch = suggest(st, () => true, now)
  expect(batch).toHaveLength(BATCH)
  expect(new Set(batch.map(x => x.i)).size).toBe(BATCH)
  const of = (why: string) => batch.filter(x => x.why === why).map(x => x.i)
  const [fresh, near, hard] = [of('next'), of('near'), of('trouble')]
  expect([fresh.length, near.length, hard.length]).toEqual([10, 5, 5])
  // grouped: next first, then near, then trouble
  expect(batch.map(x => x.why)).toEqual([...fresh.map(() => 'next'), ...near.map(() => 'near'), ...hard.map(() => 'trouble')])
  for (const i of fresh) expect(!st.cards[i] && p(st, i) < 0.5).toBe(true)
  for (const i of near) expect(!st.cards[i] && p(st, i) >= 0.5 && p(st, i) < SURE).toBe(true)
  for (const i of hard) expect(st.cards[i]!.l >= 2 || status(st.cards[i]) === 'learning').toBe(true)
  expect(batch.filter(x => x.missed).every(x => x.missed === 2)).toBe(true)
  // each shared among the kinds by the mix, 1:4:2
  expect(kinds(st, fresh)).toEqual([1, 6, 3])
  expect(kinds(st, near)).toEqual([1, 3, 1])
  // what Learn would bring in next is what it would ask first, of a kind
  const words = sched({ on: [false, true, false] })
  expect(suggest(words, () => true, 0)[0].i).toBe(next(words, 0)!.i)
})

it('what one source cannot fill comes from the others, and a kind not studied, or an item hidden, is not suggested', () => {
  const st = sched({ on: [true, true, false] })
  const batch = suggest(st, () => true, 0)
  expect(batch).toHaveLength(BATCH)
  expect(batch.filter(x => x.why === 'trouble')).toHaveLength(0)            // no cards: nothing hard in Learn
  expect(batch.filter(x => x.why === 'next')).toHaveLength(15)
  expect(kinds(st, batch.map(x => x.i))[GRAMMAR]).toBe(0)
  st.off = new Uint8Array(st.deck.n)
  st.off[batch[0].i] = 1
  expect(suggest(st, () => true, 0).map(x => x.i)).not.toContain(batch[0].i)
  // and what may not be suggested is passed over for the next best
  const left = new Set(batch.map(x => x.i))
  const again = suggest(st, i => !left.has(i), 0)
  expect(again).toHaveLength(BATCH)
  expect(again.some(x => left.has(x.i))).toBe(false)
  // a small batch is shared the same way: 2, 1 and 1, and with nothing hard in Learn, its one to what comes next
  expect(suggest(sched(), () => true, 0, 4).map(x => x.why)).toEqual(['next', 'next', 'next', 'near'])
})

it('what is in the pile, or was taken out lately, is not suggested; what was taken out comes back after some months', () => {
  const now = 400 * DAY
  expect(free(undefined, now)).toBe(true)
  expect(free({ t: now - DAY }, now)).toBe(false)
  expect(free({ t: -(now - DAY) }, now)).toBe(false)
  expect(free({ t: -(now - AWAY + DAY) }, now)).toBe(false)
  expect(free({ t: -(now - AWAY) }, now)).toBe(true)
  expect(AWAY).toBe(90 * DAY)
})

it('a sitting begins with what was to be seen again soon, then what has gone longest unseen; each card once', () => {
  const pile: { i: number; p: Place }[] = [
    { i: 1, p: { t: 10, seen: 500 } },
    { i: 2, p: { t: 20 } },                    // never flipped: unseen since it was put in
    { i: 3, p: { t: 5, seen: 100 } },
    { i: 4, p: { t: 30, seen: 900, soon: true } },
    { i: 5, p: { t: 20 } },
  ]
  const ways = new Set<string>()
  for (let seed = 1; seed < 20; seed++) {
    const o = order(pile, rng(seed))
    expect(o[0]).toBe(4)
    expect([...o.slice(1, 3)].sort()).toEqual([2, 5])
    expect(o.slice(3)).toEqual([3, 1])
    ways.add(o.join())
  }
  expect(ways.size).toBe(2)                    // ties at random
})

it('a card flipped is kept, seen again soon, or taken out; of two devices the later says', () => {
  const p: Place = { t: 100, seen: 200 }
  expect(flip(p, 'keep', 300)).toEqual({ t: 100, seen: 300 })
  expect(flip(p, 'soon', 300)).toEqual({ t: 100, seen: 200, soon: true })
  expect(flip({ t: 100 }, 'soon', 300)).toEqual({ t: 100, soon: true })
  expect(flip(flip(p, 'soon', 300), 'keep', 400)).toEqual({ t: 100, seen: 400 })
  const out = flip(p, 'out', 300)
  expect(out).toEqual({ t: -300, seen: 300 })
  expect([isIn(p), isIn(out), isIn(undefined)]).toEqual([true, false, false])
  // taken out after it was put in: out; put in again after: in; the same, flipped later: that one
  expect(later(p, out)).toBe(out)
  expect(later({ t: 400 }, out)).toEqual({ t: 400 })
  expect(later(p, { t: 100, seen: 250 })).toEqual({ t: 100, seen: 250 })
  expect(later(undefined, p)).toBe(p)
  // what cannot be read is left out
  expect(cleanPile({ a: { t: 5, seen: 'x', soon: 1 }, b: { t: 0 }, c: 'no', d: { t: -7, seen: 3, soon: true } }))
    .toEqual({ a: { t: 5 }, d: { t: -7, seen: 3, soon: true } })
  expect(cleanPile(undefined)).toEqual({})
})
