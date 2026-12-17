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

export const BATCH = 20
/** How a batch is shared among where suggestions come from: half, a quarter, a quarter. */
export const SHARES: [Why, number][] = [['next', 0.5], ['near', 0.25], ['trouble', 0.25]]
/** What Learn is this sure is known is not suggested as near the level: it is surely known. */
export const SURE = 0.9

/** Whole numbers adding up to the sum of `parts`, each as near its part as can be (largest remainders). */
function apportion(parts: number[]): number[] {
  const total = Math.round(parts.reduce((a, b) => a + b, 0)), out = parts.map(Math.floor)
  const by = parts.map((p, j) => ({ j, r: p - Math.floor(p) })).sort((a, b) => b.r - a.r || a.j - b.j)
  for (let left = total - out.reduce((a, b) => a + b, 0), k = 0; left > 0; left--, k++) out[by[k % by.length].j]++
  return out
}

/** Up to `want` items from one list per kind, best first, shared among the kinds by the mix; what a kind cannot
 * fill goes to the others. `at` is how far each list has been taken from, and moves on. */
function share(lists: number[][], at: number[], want: number, mix: readonly number[]): number[] {
  const out: number[] = []
  while (out.length < want) {
    const open: number[] = KINDS.filter(k => at[k] < lists[k].length)
    if (!open.length) break
    const total = open.reduce((a, k) => a + mix[k], 0)
    const quota = apportion(open.map(k => (want - out.length) * (total > 0 ? mix[k] / total : 1 / open.length)))
    let got = 0
    open.forEach((k, j) => { for (let q = 0; q < quota[j] && at[k] < lists[k].length; q++, got++) out.push(lists[k][at[k]++]) })
    if (!got) break
  }
  return out
}

/** A batch of suggestions for the pile: half what Learn would bring in next, a quarter what lies just below the
 * level, a quarter what Learn finds hard; each shared among the kinds studied by the learner's mix, and what one
 * cannot fill taken from the others. `may` says whether an item may be suggested at all (see free); what is hidden,
 * or of a kind not studied, is not. Grouped by where each comes from, the best of each first.
 *
 * Next and near are ranked as Learn ranks new items (queue.ts, lnNew: how useful, by the chance it is not known);
 * trouble by how much of it is remembered now, the least first. */
export function suggest(st: Sched, may: (i: number) => boolean, now: number, n = BATCH): Suggestion[] {
  const { deck, cards, fits, on, off, mix } = st
  const lists = SHARES.map(() => KINDS.map((): number[] => []))
  const weight = new Float64Array(deck.n)
  for (let i = 0; i < deck.n; i++) {
    const k = deck.kind[i] as Kind, c = cards[i]
    if (!on[k] || off?.[i] || !may(i)) continue
    if (c) {
      if (c.l >= 2 || status(c) === 'learning') { lists[2][k].push(i); weight[i] = -held(c, now) }
      continue
    }
    const p = pKnown(deck.x[i], fits[k])
    if (p >= SURE) continue
    lists[p < 0.5 ? 0 : 1][k].push(i)
    weight[i] = lnNew(deck.use[i], 1 - p)
  }
  for (const source of lists) for (const list of source) list.sort((a, b) => weight[b] - weight[a] || a - b)
  const at = SHARES.map(() => [0, 0, 0])
  const quota = apportion(SHARES.map(([, part]) => n * part))
  const picked = SHARES.map((_, j) => share(lists[j], at[j], quota[j], mix))
  // what one source could not fill, from the others in turn
  for (let j = 0, short = n - picked.flat().length; j < SHARES.length && short > 0; j++) {
    const more = share(lists[j], at[j], short, mix)
    picked[j].push(...more)
    short -= more.length
  }
  return picked.flatMap((list, j) => list.map((i): Suggestion => {
    const why = SHARES[j][0], c = cards[i]
    return why === 'trouble' && c && c.l >= 2 ? { i, why, missed: c.l } : { i, why }
  }))
}
