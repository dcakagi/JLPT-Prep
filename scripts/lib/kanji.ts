// Kanji cards, from KANJIDIC2, with JLPT levels from kanji-data and from the words that use them.
import { kanjiOf, toKatakana } from '../../src/core/ja.ts'
import type { Freq } from './freq.ts'
import type { KChar } from './jmdict.ts'
import type { WordCard } from './words.ts'

export type KanjiCard = {
  ch: string
  level: number
  from: 'list' | 'word' | 'old list' | 'none'   // where the level is from
  on: string[]          // katakana
  kun: string[]         // as KANJIDIC writes them, without the hyphens: あ.う
  meanings: string[]
  strokes: number
  grade?: number
  freq: number          // share of all kanji written
  joyo: boolean
}

/** The levels before 2010, as today's: the old level 2 was split into N3 and N2, and is taken as the harder. */
const OLD: Record<number, number> = { 4: 5, 3: 4, 2: 2, 1: 1 }

/** The kanji to learn: the 2,136 jōyō kanji, and any other the word cards are written with.
 * (The usual "N1 kanji list" has some 250 kanji used only in names and lacks some 170 jōyō ones.)
 *
 * A kanji's level: the list's, where it has one. Else that of the easiest word asked that has it: a kanji is
 * needed as soon as a word with it is. Else the level it had before 2010. Else N1. */
export function buildKanji(chars: KChar[], levels: Record<string, { jlpt_new?: number | null }>, words: WordCard[], freq: Freq): KanjiCard[] {
  const byWord = new Map<string, number>()
  for (const w of words) if (w.readings.length) for (const ch of kanjiOf(w.form)) byWord.set(ch, Math.max(byWord.get(ch) ?? 0, w.level))
  const out: KanjiCard[] = []
  for (const c of chars) {
    const grade = c.misc.grade ?? undefined
    const joyo = grade !== undefined && grade <= 8
    if (!joyo && !byWord.has(c.literal)) continue
    const listed = levels[c.literal]?.jlpt_new ?? undefined
    const old = c.misc.jlptLevel ? OLD[c.misc.jlptLevel] : undefined
    const [level, from] = (listed ? [listed, 'list'] : byWord.has(c.literal) ? [byWord.get(c.literal)!, 'word'] : old ? [old, 'old list'] : [1, 'none']) as [number, KanjiCard['from']]
    const groups = c.readingMeaning?.groups ?? []
    const readings = groups.flatMap(g => g.readings)
    const tidy = (r: string) => r.replace(/^-|-$/g, '')
    out.push({
      ch: c.literal, level, from,
      on: [...new Set(readings.filter(r => r.type === 'ja_on').map(r => toKatakana(tidy(r.value))))],
      kun: [...new Set(readings.filter(r => r.type === 'ja_kun').map(r => tidy(r.value)))],
      meanings: groups.flatMap(g => g.meanings).filter(m => m.lang === 'en').map(m => m.value),
      strokes: c.misc.strokeCounts[0] ?? 0, grade, freq: freq.kanji.get(c.literal) ?? 0, joyo,
    })
  }
  return out
}

/** The main meanings, short: the first few, up to about 40 characters. */
export function shortMeaning(meanings: string[]): string {
  const out: string[] = []
  let length = 0
  for (const m of meanings.slice(0, 4)) {
    if (out.length && length + m.length > 40) break
    out.push(m); length += m.length + 2
  }
  return out.join('; ')
}
