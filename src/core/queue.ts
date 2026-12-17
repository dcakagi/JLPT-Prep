// Adapted from kanly's src/levels.ts (https://github.com/stared/kanly), MIT, Copyright (c) 2026 Piotr Migdał.
import { logPhi, pKnown, type Fit } from './placement.ts'
import { B, DAY, held, lastAsked, missedFor, status, type Card, type Mem } from './srs.ts'

/*
One queue. What is asked next is one item, never seen or seen before: the one with the largest weight.

An item never seen has the weight: expected usefulness per expected effort,

  w = (1 − p) f / ((1 − p) + p ρ)          (in logs, plus τ g)

f is how useful it is (how often it is met in text, on one scale for kanji, words and grammar), p the chance it
was known before (placement.ts), ρ the effort of a quiz on something already known relative to learning it. Nothing
is left out for being likely known: its weight has the chance that it is not, so a learner at N2 is asked about
what lies near the edge of N2 long before 日, and about 日 never. g is Gumbel noise fixed per item: τ > 0 gives
variety at some cost in usefulness.

A card's turn comes as its recall (srs.ts) falls. With q the recall lost, its weight is

  w = f exp(−(q̂ − q) / δ)   while q < q̂,      w = f (1 + q − q̂)   from then on.

Until its recall has fallen by q̂ a card is put off exponentially; from then on it goes before any new item no more
useful. So there are no due dates: after a week away the cards most worth asking come first, and new items come
back as those are answered.

Three things are added to kanly's queue.
- Kinds. Which kind the next new item is (kanji, word or grammar) follows the learner's mix, since no common
  scale of usefulness can say how many words a grammar pattern is worth.
- Kanji before words. A new word is preceded by the kanji in it that are likely new.
- Kanji through words. A kanji that is known is asked through a known word that has it (via), which asks both.
*/
export const KANJI = 0, WORD = 1, GRAMMAR = 2
export type Kind = 0 | 1 | 2
export const KINDS: Kind[] = [KANJI, WORD, GRAMMAR]

export const RHO = 0.3
/** The recall lost at which a card's turn comes, and how sharply it is put off before that. */
export const Q_ASK = 0.07
export const DELTA = 0.01
/** A card is not asked at all until this much of its recall is lost: each right answer at full recall changes
 * nothing, and with nothing left that is worth a question there is nothing to ask, until time has passed. */
export const Q_MIN = 0.01
/** A card missed again and again is asked at longer and longer waits: its weight is divided by
 * (1 + missed for / time since it was asked)^SPACING. */
export const SPACING = 2

const effortOf = (q: number, teach = 1) => q * teach + (1 - q) * RHO
/** The recall lost at which asking a card gains the most memory per effort (for the record: the queue asks sooner,
 * as a learner comes back once a day, not at the best moment). */
export const Q_BEST = Array.from({ length: 99 }, (_, i) => (i + 1) / 100)
  .reduce((best, q) => (1 - q) * Math.log(1 + B * q) / effortOf(q) > (1 - best) * Math.log(1 + B * best) / effortOf(best) ? q : best, 0.01)

/** ln of the weight of an item never seen, of use f, not known with chance q, that takes `teach` to learn. */
export const lnNew = (f: number, q: number, teach = 1) => Math.log(f * 1e6 + 1e-3) + Math.log(q + 1e-30) - Math.log(effortOf(q, teach))
/** ln of the weight of a card of use f whose recall has fallen by q. */
export const lnCard = (f: number, q: number, delta = DELTA, at = Q_ASK) =>
  Math.log(f * 1e6 + 1e-3) - Math.max(0, at - q) / delta + Math.log(1 + Math.max(0, q - at))

/** What there is to learn, as columns over the items. Fixed while the app runs.
 * use: usefulness, a share of text; x: difficulty on the scale of placement.ts; two: has a second memory
 * (reading or usage); parts: for a word, the kanji in it; usedIn: for a kanji, the words that have it. */
export type Deck = {
  n: number
  kind: Uint8Array
  use: Float64Array
  x: Float32Array
  two: Uint8Array
  parts: (readonly number[] | undefined)[]
  usedIn: (readonly number[] | undefined)[]
}

/** What changes: the cards, the level of each kind, and what the learner set.
 * on: the kinds studied; mix: how often a new item of each kind leads; off: items the learner hid;
 * pace: added to the ln weight of every new item, so above 0 new items come sooner against cards and below 0 later
 * (ln 2 doubles what a new item is taken to be worth); tau: how varied the choice of the next new item is;
 * seed: fixes the noise. */
export type Sched = {
  deck: Deck
  cards: (Card | undefined)[]
  fits: [Fit, Fit, Fit]
  on: [boolean, boolean, boolean]
  mix: [number, number, number]
  off?: Uint8Array
  pace: number
  tau: number
  seed: number
}

/** own: the item was chosen by the learner (one they starred), not by the queue. Asked for the first time it gets
 * its card as any item does, but the level does not learn from the answer: what a learner picks out is no sample
 * of what they know. */
export type Ask = { i: number; kind: 'new' | 'review'; via?: number; own?: boolean }
/** fresh: false asks no new item; reviews: false no card; only: narrows both to some items.
 * owed: a new item is owed, and goes before the known cards whose turn has come (not before those being learned).
 * The caller says so when new items have not come for a while: after days away every card's turn has come, and by
 * weight alone days more would pass on cards before anything new. */
export type Options = { fresh?: boolean; reviews?: boolean; only?: (i: number) => boolean; owed?: boolean }

/** ln(f · 10⁶), the part of every weight that never changes, kept per deck. */
const LN_USE = new WeakMap<Deck, Float64Array>()
function lnUse(deck: Deck): Float64Array {
  let ln = LN_USE.get(deck)
  if (!ln) LN_USE.set(deck, ln = Float64Array.from(deck.use, f => Math.log(f * 1e6 + 1e-3)))
  return ln
}

/** The part of a new item's ln weight that comes from its level: ln q − ln(q + (1 − q) ρ), with q = Φ(−z) the
 * chance it is not known, z how far below the edge it is in blurs. From a table, as it is wanted for every unseen
 * item at every question; beyond the table, 0 far above the edge and the tail of ln Φ far below. */
const Z_MAX = 8, Z_STEP = 0.01
const UNKNOWN = Float64Array.from({ length: 2 * Z_MAX / Z_STEP + 2 }, (_, j) => {
  const q = Math.exp(logPhi(Z_MAX - j * Z_STEP))
  return Math.log(q + 1e-30) - Math.log(effortOf(q))
})
function unknown(z: number): number {
  if (z <= -Z_MAX) return 0
  if (z >= Z_MAX) return logPhi(-z) - Math.log(RHO)
  const at = (z + Z_MAX) / Z_STEP, j = Math.floor(at)
  return UNKNOWN[j] + (UNKNOWN[j + 1] - UNKNOWN[j]) * (at - j)
}

/** A number in [0, 1) fixed by two integers. */
export function hash(a: number, b: number): number {
  let h = 2166136261 ^ b
  h = Math.imul(h ^ (a & 0xffff), 16777619)
  h = Math.imul(h ^ (a >>> 16), 16777619)
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13
  return ((h >>> 0) + 0.5) / 2 ** 32
}
/** Fixed noise per item, the same every visit, so what comes next does not jump around. */
const gumbel = (i: number, seed: number) => -Math.log(-Math.log(hash(i, seed)))

/** What to ask now: a card, or the next new item; nothing when nothing is worth a question yet.
 *
 * A card's turn has come when its weight is above that of a new item: the next new one of its own kind, or one no
 * more useful than the card itself, whichever is the lower bar. The first is kanly's rule, and asks what is more
 * useful than anything new sooner (at 97% recall rather than 93%). The second is needed here because cards are not
 * made in order of usefulness: a kanji comes before the word that needs it, and what lies at the edge of the level
 * is checked early. By the first rule alone such a card would wait for as long as anything new of its kind is more
 * useful, and be forgotten. Kinds are kept apart because usefulness is on one scale within a kind only.
 *
 * Of the cards whose turn has come, those still being learned (a memory under a day) go first: asked late, what
 * was learned minutes ago is gone, and the question that taught it was wasted. Then the largest weight. With no
 * card to ask, the next new item, of the kind the mix leads with. */
export function next(st: Sched, now: number, of: Options = {}): Ask | undefined {
  const { deck, cards, fits, on, off, tau, seed, pace } = st
  const ln = lnUse(deck)
  let made = 0
  const fresh = [-1, -1, -1], w = [-Infinity, -Infinity, -Infinity]
  // per stage (0 learning, 1 known) and kind: the best card past its own bar, and the best card whatever its bar
  const own = [-1, -1, -1, -1, -1, -1], ownTop = Array<number>(6).fill(-Infinity)
  const any = [-1, -1, -1, -1, -1, -1], anyTop = Array<number>(6).fill(-Infinity)
  for (let i = 0; i < deck.n; i++) {
    const k = deck.kind[i], c = cards[i]
    if (c) made++
    if (!on[k] || off?.[i] || (of.only && !of.only(i))) continue
    if (c) {
      if (of.reviews === false) continue
      // nothing lost yet: asked moments ago, or a memory of years (cheaper than the exponentials below)
      const s = c.r ? Math.min(c.m.s, c.r.s) : c.m.s, since = now - lastAsked(c)
      if (since < Q_MIN * s * 86_400_000) continue
      const q = 1 - held(c, now)
      if (q < Q_MIN) continue
      // the weight against a new item as useful as the card. The noise changes with every answer, or the same
      // card would be favoured for good
      const rel = -Math.max(0, Q_ASK - q) / DELTA + Math.log(1 + Math.max(0, q - Q_ASK))
        - SPACING * Math.log(1 + missedFor(c) / Math.max(1, since)) + (tau && tau * gumbel(i, seed + c.n + 1))
      const v = ln[i] + rel, j = (s < 1 ? 0 : 3) + k
      if (rel > pace && v > ownTop[j]) { ownTop[j] = v; own[j] = i }
      if (v > anyTop[j]) { anyTop[j] = v; any[j] = i }
    } else if (of.fresh !== false) {
      const v = ln[i] + unknown((fits[k].mu - deck.x[i]) / fits[k].T) + (tau && tau * gumbel(i, seed))
      if (v > w[k]) { w[k] = v; fresh[k] = i }
    }
  }
  const k = lead(st, fresh, made)
  for (const stage of [0, 3]) {
    if (stage && of.owed && k >= 0) break
    let card = -1, most = -Infinity
    for (const k of KINDS) {
      const j = stage + k
      if (ownTop[j] > most) { most = ownTop[j]; card = own[j] }
      if (anyTop[j] > most && (fresh[k] < 0 || anyTop[j] > w[k] + pace)) { most = anyTop[j]; card = any[j] }
    }
    if (card >= 0) return { i: card, kind: 'review', ...through(st, card, now) }
  }
  if (k < 0) return undefined
  return { i: before(st, fresh[k], of), kind: 'new' }
}

/** The kind of the next new item: by the learner's mix, among the kinds that have one. Fixed until a card is made,
 * so the same question is found again on every look. */
function lead(st: Sched, fresh: number[], made: number): number {
  let total = 0
  for (const k of KINDS) if (fresh[k] >= 0) total += st.mix[k]
  if (total <= 0) return KINDS.find(k => fresh[k] >= 0) ?? -1
  let u = hash(made, st.seed ^ 0x9e3779b9) * total
  for (const k of KINDS) if (fresh[k] >= 0 && (u -= st.mix[k]) < 0) return k
  return KINDS.findLast(k => fresh[k] >= 0 && st.mix[k] > 0) ?? -1
}

/** A new word is preceded by the kanji in it that are likely new: the first of them, or the word itself. */
function before(st: Sched, i: number, of: Options): number {
  if (st.deck.kind[i] !== WORD || !st.on[KANJI]) return i
  for (const k of st.deck.parts[i] ?? [])
    if (!st.cards[k] && !st.off?.[k] && (!of.only || of.only(k)) && pKnown(st.deck.x[k], st.fits[KANJI]) < 0.5) return k
  return i
}

/** A known kanji is asked through a known word that has it: the one whose own recall has fallen the most. Reading
 * the word shows the kanji is still read, and the word is reviewed by the same question. */
function through(st: Sched, i: number, now: number): { via?: number } {
  if (st.deck.kind[i] !== KANJI || status(st.cards[i]) !== 'known' || !st.on[WORD]) return {}
  let via = -1, low = Infinity
  for (const w of st.deck.usedIn[i] ?? []) {
    const c = st.cards[w]
    if (!c || !c.r || st.off?.[w] || status(c) !== 'known') continue
    const h = held(c, now)
    if (h < low) { low = h; via = w }
  }
  return via < 0 ? {} : { via }
}

/** Whether a new item is owed (Options.owed): none came in the last `every` − 1 questions. `since` counts the
 * questions since the last new item. With every = 10 at least one question in ten is new. 0 owes nothing. */
export const owed = (since: number, every: number) => every > 0 && since >= every - 1

/** In how many days a card's turn comes, if nothing else is more worth asking: when Q_ASK of its weaker memory is
 * lost. 0 once it has come. */
export function due(c: Card, now: number): number {
  const wait = (m: Mem) => m.s * -Math.log(1 - Q_ASK) - (now - m.t) / DAY
  return Math.max(0, Math.min(wait(c.m), c.r ? wait(c.r) : Infinity))
}

/** The chance an item is known now: a card by its recall, the rest by the chance it was known before. */
export function knows(st: Sched, i: number, now: number): number {
  const c = st.cards[i]
  return c ? held(c, now) : pKnown(st.deck.x[i], st.fits[st.deck.kind[i]])
}

/** How an item stands with this learner. With a card: learning or known. Without one: assumed, if the level makes
 * it more likely known than not, else new. */
export type Standing = 'new' | 'assumed' | 'learning' | 'known'
export function standing(st: Sched, i: number): Standing {
  const c = st.cards[i]
  if (c) return status(c) === 'known' ? 'known' : 'learning'
  return pKnown(st.deck.x[i], st.fits[st.deck.kind[i]]) > 0.5 ? 'assumed' : 'new'
}
