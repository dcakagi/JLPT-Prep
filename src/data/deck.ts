// The index as the scheduler wants it: one row of numbers per item, kanji first, then words, then grammar.
import { kanjiOf } from '../core/ja.ts'
import { SCALE } from '../core/placement.ts'
import { GRAMMAR, KANJI, WORD, type Deck, type Kind } from '../core/queue.ts'
import { itemId, KEYS, type Index, type Key } from './types.ts'

export type Data = {
  index: Index
  deck: Deck
  /** Where each kind's items begin: kanji, words, grammar, and the end. */
  from: [number, number, number, number]
  /** Each item's name, as progress is kept under: k:幕, w:1198180:会. */
  id: string[]
  at: Map<string, number>
  level: Uint8Array
  kanji: string[]
}

export function makeData(index: Index): Data {
  const kanji = [...index.k.ch]
  const counts = [kanji.length, index.w.id.length, index.g.id.length]
  const from: Data['from'] = [0, counts[0], counts[0] + counts[1], counts[0] + counts[1] + counts[2]]
  const n = from[3]
  const deck: Deck = {
    n, kind: new Uint8Array(n), use: new Float64Array(n), x: new Float32Array(n), two: new Uint8Array(n),
    parts: Array(n), usedIn: Array(n),
  }
  const level = new Uint8Array(n), id = Array<string>(n)
  const columns = [index.k, index.w, index.g]
  for (const kind of [KANJI, WORD, GRAMMAR]) {
    const { l, u } = columns[kind]
    for (let row = 0; row < counts[kind]; row++) {
      const i = from[kind] + row
      deck.kind[i] = kind
      deck.use[i] = 10 ** (-u[row] / 100)
      // a row's number is its difficulty rank (types.ts): spread over the scale the levels are fitted on
      deck.x[i] = (row + 0.5) / counts[kind] * SCALE
      level[i] = +l[row]
    }
  }
  const kanjiAt = new Map(kanji.map((ch, row) => [ch, row]))
  const usedIn: number[][] = kanji.map(() => [])
  kanji.forEach((ch, row) => { id[row] = itemId('k', ch); deck.two[row] = 1 })
  index.w.id.forEach((wid, row) => {
    const i = from[WORD] + row
    id[i] = itemId('w', wid)
    if (!index.w.r[row]) return          // asked in kana: a meaning to know, nothing to read
    deck.two[i] = 1
    const parts = [...new Set(kanjiOf(index.w.f[row]))].map(ch => kanjiAt.get(ch)).filter(k => k !== undefined)
    if (parts.length) deck.parts[i] = parts
    for (const k of parts) usedIn[k].push(i)
  })
  usedIn.forEach((words, row) => { if (words.length) deck.usedIn[row] = words })
  index.g.id.forEach((gid, row) => {
    const i = from[GRAMMAR] + row
    id[i] = itemId('g', gid)
    // asked for its meaning; and where it has the sentences for that, by filling it in: its second memory
    if (index.g.cz[row] === '1') deck.two[i] = 1
  })
  return { index, deck, from, id, at: new Map(id.map((name, i) => [name, i])), level, kanji }
}

export const kindOf = (d: Data, i: number) => d.deck.kind[i] as Kind
export const rowOf = (d: Data, i: number) => i - d.from[d.deck.kind[i]]
export const keyOf = (d: Data, i: number): Key => KEYS[d.deck.kind[i]]

/** What an item is shown as. readings: for a word those accepted, the main one first; for a kanji its on readings,
 * then its kun readings as KANJIDIC writes them (あ.う). */
export type Shown = { kind: Kind; row: number; form: string; gloss: string; readings: string[]; level: number }
export function shown(d: Data, i: number): Shown {
  const kind = kindOf(d, i), row = rowOf(d, i), level = d.level[i], { k, w, g } = d.index
  if (kind === KANJI) return { kind, row, level, form: d.kanji[row], gloss: k.g[row], readings: [...split(k.on[row], ','), ...split(k.kun[row], ',')] }
  if (kind === WORD) return { kind, row, level, form: w.f[row], gloss: w.g[row], readings: split(w.r[row], '|') }
  return { kind, row, level, form: g.pat[row], gloss: g.g[row], readings: [] }
}
const split = (s: string, by: string) => s ? s.split(by) : []

/** Where a learner at a level stands on the scale of difficulty: past all of the easier levels and `share` of that
 * one. Level 0 is a beginner: below the first item, so that nothing is taken as known. */
export function edge(d: Data, kind: Kind, level: number, share = 0.75): number {
  const a = d.from[kind], b = d.from[kind + 1]
  if (!level || a === b) return -1.5 * 200
  let first = b, last = a
  for (let i = a; i < b; i++) if (d.level[i] === level) { first = Math.min(first, i); last = Math.max(last, i) }
  if (first > last) return 0
  return (first - a + share * (last + 1 - first)) / (b - a) * SCALE
}
