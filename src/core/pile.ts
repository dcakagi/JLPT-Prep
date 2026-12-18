// The flashcard pile: items the learner flips through, kept apart from what Learn asks. Items come into it by hand
// or from a batch of suggestions the learner approves, and leave it when the learner says they know them. Nothing
// here moves a card or the level: what is flipped is not a question.
import { pKnown } from './placement.ts'
import { KINDS, lnNew, type Kind, type Sched } from './queue.ts'
import { DAY, held, status } from './srs.ts'

/** One item's place in the pile, by its name.
 * t: in the pile since t; below 0, out of it since −t (taken out as known, or left unchecked among suggestions).
 * The time is kept for both, so that when two devices are put together the later of the two says which it is.
 * seen: when it was last flipped and kept or taken out. soon: it was to be seen again soon when the sitting ended,
 * and so comes first in the next. */
export type Place = { t: number; seen?: number; soon?: boolean }
export type Pile = Record<string, Place>

export const isIn = (p: Place | undefined) => !!p && p.t > 0

/** What is out of the pile comes back among suggestions after this long. */
export const AWAY = 90 * DAY
/** Whether an item may be suggested: not in the pile, nor taken out or left unchecked lately. */
export const free = (p: Place | undefined, now: number) => !p || (p.t < 0 && now + p.t >= AWAY)

/** Of two records of an item, the one that says what was done last: the later put in or taken out, or of the same,
 * the one flipped later. */
export function later(a: Place | undefined, b: Place | undefined): Place | undefined {
  if (!a || !b) return a ?? b
  if (Math.abs(a.t) !== Math.abs(b.t)) return Math.abs(a.t) > Math.abs(b.t) ? a : b
  return (b.seen ?? 0) > (a.seen ?? 0) ? b : a
}

/** A pile as read from storage or a backup: what cannot be read is left out. */
export function cleanPile(x: unknown): Pile {
  const out: Pile = {}
  for (const [name, p] of Object.entries(x && typeof x === 'object' ? x : {})) {
    const { t, seen, soon } = (p ?? {}) as Place
    if (typeof t !== 'number' || !Number.isFinite(t) || t === 0) continue
    out[name] = { t, ...(typeof seen === 'number' && Number.isFinite(seen) && { seen }), ...(soon === true && { soon }) }
  }
  return out
}

/** After a card is flipped: kept in the pile, to be seen again soon in this sitting, or taken out as known. */
export type Flip = 'keep' | 'soon' | 'out'
export function flip(p: Place, how: Flip, now: number): Place {
  if (how === 'soon') return { t: p.t, ...(p.seen !== undefined && { seen: p.seen }), soon: true }
  return { t: how === 'out' ? -now : p.t, seen: now }
}

/** A card sent to be seen again soon comes back after this many others, or at the end if fewer are left. */
export const SOON = 5

/** The order of a sitting: what was to be seen again soon when the last one ended first, then what has gone
 * longest without being seen (a card never flipped, since it was put in). Ties at random: `rnd` gives numbers in
 * [0, 1). */
export function order(items: { i: number; p: Place }[], rnd: () => number): number[] {
  return items.map(({ i, p }) => ({ i, soon: p.soon ? 0 : 1, at: p.seen ?? p.t, tie: rnd() }))
    .sort((a, b) => a.soon - b.soon || a.at - b.at || a.tie - b.tie).map(x => x.i)
}

/** Where a suggestion comes from. next: what Learn would bring in next, just past the level. near: what Learn takes
 * as known, but is not sure of. trouble: what Learn has had missed more than once, or is still teaching. */
export type Why = 'next' | 'near' | 'trouble'
export type Suggestion = { i: number; why: Why; missed?: number }

/** How many of each kind a batch has, kanji, words and grammar: what it starts at, until the learner sets their
 * own, and the most of one kind. */
export type Counts = [number, number, number]
export const BATCH: Counts = [5, 10, 5]
export const MOST = 50
/** How each kind's count is shared among where suggestions come from: half, a quarter, a quarter. */
export const SHARES: [Why, number][] = [['next', 0.5], ['near', 0.25], ['trouble', 0.25]]
/** What Learn is this sure is known is suggested as near the level only to make up a count nothing else can. */
export const SURE = 0.9

/** Whole numbers adding up to the sum of `parts`, each as near its part as can be (largest remainders). */
function apportion(parts: number[]): number[] {
  const total = Math.round(parts.reduce((a, b) => a + b, 0)), out = parts.map(Math.floor)
  const by = parts.map((p, j) => ({ j, r: p - Math.floor(p) })).sort((a, b) => b.r - a.r || a.j - b.j)
  for (let left = total - out.reduce((a, b) => a + b, 0), k = 0; left > 0; left--, k++) out[by[k % by.length].j]++
  return out
}

/** A batch of suggestions for the pile: of each kind as many as `counts` says, kanji, words and grammar. Of a kind,
 * half what Learn would bring in next, a quarter what lies just below the level, a quarter what Learn finds hard;
 * what one of these cannot fill comes from the others of the same kind, and last from what Learn is sure is known,
 * the least sure first. A kind is never made up with another: the learner asked for so many of each. Fewer come
 * only where a kind has no more to give.
 *
 * `may` says whether an item may be suggested at all (see free); what is hidden is not. Kinds are not as Learn
 * studies them: the pile is the learner's own. In the order kanji, words, grammar; of each, by where it comes from,
 * the best first: next and near ranked as Learn ranks new items (queue.ts, lnNew: how useful, by the chance it is
 * not known), trouble by how much of it is remembered now, the least first. */
export function suggest(st: Sched, may: (i: number) => boolean, now: number, counts: readonly number[] = BATCH): Suggestion[] {
  const { deck, cards, fits, off } = st
  const want = KINDS.map(k => Math.max(0, Math.min(MOST, Math.floor(counts[k] || 0))))
  // of each kind: next, near, trouble, and what Learn is sure of
  const lists = KINDS.map(() => [[], [], [], []] as number[][])
  const weight = new Float64Array(deck.n)
  for (let i = 0; i < deck.n; i++) {
    const k = deck.kind[i] as Kind, c = cards[i]
    if (!want[k] || off?.[i] || !may(i)) continue
    if (c) {
      if (c.l >= 2 || status(c) === 'learning') { lists[k][2].push(i); weight[i] = -held(c, now) }
      continue
    }
    const p = pKnown(deck.x[i], fits[k])
    lists[k][p < 0.5 ? 0 : p < SURE ? 1 : 3].push(i)
    weight[i] = p < SURE ? lnNew(deck.use[i], 1 - p) : -p
  }
  const out: Suggestion[] = []
  for (const k of KINDS) {
    const own = lists[k], at = [0, 0, 0, 0]
    for (const list of own) list.sort((a, b) => weight[b] - weight[a] || a - b)
    const take = (j: number, n: number) => { const got = own[j].slice(at[j], at[j] + n); at[j] += got.length; return got }
    const picked = apportion(SHARES.map(([, part]) => want[k] * part)).map((n, j) => take(j, n))
    // what one source could not fill, from the others in turn, and last from what is surely known, as near
    for (let j = 0, short = want[k] - picked.flat().length; j < 4 && short > 0; j++) {
      const more = take(j, short)
      picked[j === 3 ? 1 : j].push(...more)
      short -= more.length
    }
    out.push(...picked.flatMap((list, j) => list.map((i): Suggestion => {
      const why = SHARES[j][0], c = cards[i]
      return why === 'trouble' && c && c.l >= 2 ? { i, why, missed: c.l } : { i, why }
    })))
  }
  return out
}
