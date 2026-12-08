// Adapted from kanly's src/levels.ts (https://github.com/stared/kanly), MIT, Copyright (c) 2026 Piotr Migdał.

/*
Where a learner's knowledge ends, for one kind of item (kanji, words or grammar).

Every item of a kind has a difficulty x: its rank among them, easiest first (by JLPT level, then by how common it
is), scaled so that the hardest is at SCALE whatever the kind. A learner who knows about μ of them knows the one at
x with probability

  p(x) = Φ((μ − x) / T)

a step at μ blurred by a Gaussian of width T. μ and T come from the posterior given the first-quiz answers so far
(right or not, allowing a lucky guess and a slip), computed exactly on a grid, with a prior centred on the level
the learner declared (give or take 400; T within a factor of 2).

kanly fits this for kanji alone, with two edges (meaning and reading) and a mix of two orders. Here it is one edge
and one order per kind, and the likelihood is kept as a running sum over the grid, so an answer costs one pass over
the grid (about 2,000 evaluations) however many came before.
*/
export const SCALE = 2136
export const T0 = 260
export const MUS = Array.from({ length: 241 }, (_, i) => -1600 + 20 * i)
export const TS = [50, 70, 100, 150, 230, 340, 500, 700]  // wider would let a few careless answers blur everything
/** An answer wrong although the item is known. */
export const SLIP = 0.03
/** How sure the declared level is of the edge: the prior's width, in units of x. */
export const PRIOR = 400

export type Fit = { mu: number; T: number }
/** start: the level declared; ll: ln likelihood of the answers at each (T, μ) of the grid, row by row; n: answers. */
export type Placement = { start: Fit; ll: Float64Array; n: number }

/** ln Φ(z), the log of the standard normal CDF, accurate in the far left tail (erfc as in Numerical Recipes). */
export function logPhi(z: number): number {
  const x = -z / Math.SQRT2, t = 1 / (1 + 0.5 * Math.abs(x))
  const ln = Math.log(t) - x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
    t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))  // ln erfc(|x|)
  return x >= 0 ? ln - Math.LN2 : Math.log1p(-Math.exp(ln) / 2)
}
export const Phi = (z: number) => Math.exp(logPhi(z))

/** The chance an item of difficulty x was known before it was first asked. */
export const pKnown = (x: number, f: Fit) => Phi((f.mu - x) / f.T)

/** Nothing answered yet. A declared level is blurrier than a person who passed it, so start sharp and let the
 * answers widen it. */
export const place = (mu: number, T = 200): Placement => ({ start: { mu, T }, ll: new Float64Array(TS.length * MUS.length), n: 0 })

/** One first-quiz answer about an item of difficulty x: right or not, where a guess is right with chance g. */
export function observe(p: Placement, x: number, right: boolean, g: number): void {
  const n = MUS.length
  for (let j = 0; j < TS.length; j++) for (let i = 0; i < n; i++) {
    const ok = Phi((MUS[i] - x) / TS[j]) * (1 - SLIP - g) + g
    p.ll[j * n + i] += Math.log(right ? ok : 1 - ok)
  }
  p.n++
}

/** The posterior means: of μ, and of T geometrically. */
export function fit(p: Placement): Fit {
  const n = MUS.length
  let top = -Infinity
  const ln = new Float64Array(TS.length * n)
  for (let j = 0; j < TS.length; j++) for (let i = 0; i < n; i++) {
    const v = p.ll[j * n + i] - (((MUS[i] - p.start.mu) / PRIOR) ** 2) / 2 - (Math.log(TS[j] / p.start.T) / Math.LN2) ** 2 / 2
    ln[j * n + i] = v
    if (v > top) top = v
  }
  let w = 0, mu = 0, lt = 0
  for (let j = 0; j < TS.length; j++) for (let i = 0; i < n; i++) {
    const q = Math.exp(ln[j * n + i] - top)
    w += q; mu += q * MUS[i]; lt += q * Math.log(TS[j])
  }
  return { mu: mu / w, T: Math.exp(lt / w) }
}

/** A new declared level: the prior moves, and the answers so far are read against it. */
export const restart = (p: Placement, mu: number, T = 200): Placement => ({ ...p, start: { mu, T } })
