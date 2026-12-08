// A made-up deck of the real one's size and shape, for tests of the scheduler that need no data.
import { SCALE } from './placement.ts'
import { GRAMMAR, KANJI, WORD, type Deck } from './queue.ts'

/** Random numbers in [0, 1), the same for the same seed (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** How many items each level has, N5 first, for kanji, words and grammar: about what the real lists have. */
export const SIZES = [
  [80, 170, 370, 380, 1390],
  [670, 630, 1650, 1740, 3010],
  [130, 120, 130, 180, 240],
]
/** ln10 of how often an item of each level is met, N5 first: N1 words are no rarer than N2 words. */
const MEAN = [-3.3, -4.0, -4.6, -5.2, -5.3]

export type Fake = Deck & { level: Uint8Array; first: number[]; edge: (kind: number, level: number) => number }

export function fakeDeck(seed = 1): Fake {
  const rand = rng(seed)
  const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand())
  const n = SIZES.flat().reduce((a, b) => a + b, 0)
  const kind = new Uint8Array(n), use = new Float64Array(n), x = new Float32Array(n), two = new Uint8Array(n), level = new Uint8Array(n)
  const parts: (number[] | undefined)[] = Array(n).fill(undefined), usedIn: (number[] | undefined)[] = Array(n).fill(undefined)
  const first: number[] = []
  let at = 0
  for (const k of [KANJI, WORD, GRAMMAR]) {
    first.push(at)
    const total = SIZES[k].reduce((a, b) => a + b, 0)
    let rank = 0
    SIZES[k].forEach((count, l) => {
      // within a level the more common is the easier: items are laid out in order of difficulty
      const fs = Array.from({ length: count }, () => 10 ** (MEAN[l] + 0.5 * normal())).sort((a, b) => b - a)
      for (const f of fs) {
        kind[at] = k; use[at] = f; level[at] = 5 - l
        x[at] = rank++ / total * SCALE
        two[at] = k === WORD ? (rand() < 0.92 ? 1 : 0) : k === GRAMMAR ? (rand() < 0.5 ? 1 : 0) : 1
        at++
      }
    })
  }
  first.push(at)
  // a word written with kanji has one to three, mostly of its own level or easier
  for (let w = first[WORD]; w < first[WORD + 1]; w++) {
    if (!two[w]) continue
    const own = new Set<number>()
    for (let j = 1 + Math.floor(rand() * 2.2); j > 0; j--) {
      const easier = rand() < 0.5
      for (let tries = 0; tries < 50; tries++) {
        const c = first[KANJI] + Math.floor(rand() * (first[KANJI + 1] - first[KANJI]))
        if (easier ? level[c] > level[w] : level[c] === level[w]) { own.add(c); break }
      }
    }
    if (!own.size) continue
    parts[w] = [...own]
    for (const c of own) (usedIn[c] ??= []).push(w)
  }
  /** The difficulty at which a level ends for a kind: what a learner who knows up to it starts from. */
  const edge = (k: number, upTo: number) => SIZES[k].slice(0, 6 - upTo).reduce((a, b) => a + b, 0) / SIZES[k].reduce((a, b) => a + b, 0) * SCALE
  return { n, kind, use, x, two, parts, usedIn, level, first, edge }
}
