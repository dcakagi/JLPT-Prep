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

/** What a sentence has where it is marked: the pattern as it stands there, with its endings (に限って for に限る),
 * its pieces joined as a pattern's are. It is what fills the blank. */
export function taken(ex: Sentence): string {
  const [ja, , , ...marks] = ex, text = plain(ja), out: string[] = []
  for (let j = 0; j + 1 < marks.length; j += 2) out.push(text.slice(marks[j], marks[j + 1]))
  return out.join('～')
}

/** The question for pattern i: one of its real sentences, a different one each time it is asked (`turn` counts
 * the times), and what it has in the blank among three others. `flagged`: sentences the learner does not want
 * (sentenceKey). Nothing if no sentence is left to ask with.
 *
 * The right choice is the pattern as the sentence has it; the others are those the data offers for that sentence,
 * each in the same form (scripts/lib/grammar.ts, confusable), less any whose meaning shares a word with the
 * pattern's: of two patterns that mean "because", both may be right. Three are drawn from the first few left, so
 * that the same sentence does not always come with the same choices. Where too few are left and the sentence has
 * the pattern as its title does, any patterns near it in difficulty make up the number; where it has it in a form
 * of its own, the next sentence is asked with instead. */
export function cloze(d: Data, i: number, more: GrammarDetail, turn: number, seed: number, flagged: (number | string)[] = []): Cloze | undefined {
  const usable = (more.ex ?? []).map((ex, j) => ({ ex, offers: more.cf?.[j] })).filter(x => x.ex.length >= 5 && x.offers !== null && !flagged.includes(sentenceKey(x.ex)))
  const me = shown(d, i), mine = new Set(said(me.gloss)), titles = bare(me.form).split(' / ')
  for (let k = 0; k < usable.length; k++) {
    const { ex, offers } = usable[(turn + k) % usable.length], right = taken(ex)
    const pool: string[] = []
    const take = (j: number, as?: string) => {
      const o = shown(d, j), label = as ?? bare(o.form)
      if (label && label !== right && !titles.includes(label) && !pool.includes(label) && !said(o.gloss).some(w => mine.has(w))) pool.push(label)
    }
    for (const o of offers ?? []) if (pool.length < FROM) { if (typeof o === 'number') take(d.from[GRAMMAR] + o); else take(d.from[GRAMMAR] + o[0], o[1]) }
    const wrong = shuffled(pool, seed).slice(0, N - 1)
    if (wrong.length === N - 1) return { ex, choices: place(right, wrong, seed) }
    if (!titles.includes(right)) continue
    // too few are like it: any pattern near it in difficulty will do
    pool.length = 0; pool.push(...wrong)
    for (const j of near(d, i, 400)) { if (pool.length >= N - 1) break; take(j) }
    return { ex, choices: place(right, pool, seed) }
  }
  return undefined
}
