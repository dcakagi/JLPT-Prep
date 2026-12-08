// A grammar pattern asked by its use: a real sentence with the pattern taken out, and four patterns to put back.
import { plain } from '../core/furigana.ts'
import { GRAMMAR } from '../core/queue.ts'
import { shuffled } from '../core/rng.ts'
import { shown, type Data } from '../data/deck.ts'
import type { GrammarDetail, Sentence } from '../data/types.ts'
import { near, place, said, type Choices } from './options.ts'

/** A pattern as it is offered for a blank: without the words that stand for the rest of the sentence at its ends.
 * "Verb ている" is ている, "A。すると B" is すると, "あまり～ない" stays. */
export function bare(pat: string): string {
  return pat.split(' / ').map(side => side
    .replace(/\([^()]*\)/g, '')
    .replace(/Verb\s*る|[いな]-Adjective|[A-Za-z][A-Za-z0-9:-]*/g, '～')
    .replace(/[。、\x20-\x7e]/g, '')
    .replace(/～+/g, '～').replace(/^～|～$/g, ''),
  ).filter(Boolean).join(' / ')
}

/** What a sentence is known by, to its reader: its number at Tatoeba, or its words. */
export const sentenceKey = (ex: Sentence): number | string => typeof ex[2] === 'number' ? ex[2] : plain(ex[0])

const N = 4, FROM = 6

export type Cloze = { ex: Sentence; choices: Choices }

/** The question for pattern i: one of its real sentences, a different one each time it is asked (`turn` counts
 * the times), and the pattern among three others. `flagged`: sentences the learner does not want (sentenceKey).
 * Nothing if no sentence is left to ask with.
 *
 * The others are those the data offers for that sentence, which could stand in the blank as far as form goes
 * (scripts/lib/grammar.ts, confusable), less any whose meaning shares a word with the pattern's: of two patterns
 * that mean "because", both may be right. Three are drawn from the first few left, so that the same sentence does
 * not always come with the same choices. */
export function cloze(d: Data, i: number, more: GrammarDetail, turn: number, seed: number, flagged: (number | string)[] = []): Cloze | undefined {
  const usable = (more.ex ?? []).map((ex, j) => ({ ex, rows: more.cf?.[j] ?? [] })).filter(x => x.ex.length >= 5 && !flagged.includes(sentenceKey(x.ex)))
  if (!usable.length) return undefined
  const { ex, rows } = usable[turn % usable.length]
  const me = shown(d, i), mine = new Set(said(me.gloss)), right = bare(me.form)
  const pool: string[] = []
  const take = (j: number) => {
    const o = shown(d, j), label = bare(o.form)
    if (label && label !== right && !pool.includes(label) && !said(o.gloss).some(w => mine.has(w))) pool.push(label)
  }
  for (const row of rows) if (pool.length < FROM) take(d.from[GRAMMAR] + row)
  const wrong = shuffled(pool, seed).slice(0, N - 1)
  if (wrong.length < N - 1) {
    // too few are like it: any pattern near it in difficulty will do
    pool.length = 0; pool.push(...wrong)
    for (const j of near(d, i, 400)) { if (pool.length >= N - 1) break; take(j) }
    return { ex, choices: place(right, pool, seed) }
  }
  return { ex, choices: place(right, wrong, seed) }
}
