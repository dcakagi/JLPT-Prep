// The choices of a multiple-choice question: the right answer and three wrong ones that could be taken for it, but
// are never right themselves.
import { toHiragana } from '../core/ja.ts'
import { hash, KANJI, WORD } from '../core/queue.ts'
import { rng, shuffled } from '../core/rng.ts'
import { kindOf, rowOf, shown, type Data } from '../data/deck.ts'

export type Choices = { options: string[]; answer: number }

const N = 4

/** The words of a gloss that say something: two glosses that share one could pass for synonyms. */
const STOP = new Set(['the', 'and', 'for', 'one', "one's", 'with', 'from', 'into', 'that', 'this', 'something', 'someone', 'etc', 'esp', 'e.g', 'being', 'make', 'become', 'get', 'have', 'not', 'out', 'off', 'over', 'person', 'thing', 'place', 'time', 'way'])
export const said = (gloss: string) => gloss.toLowerCase().split(/[^a-z']+/).filter(w => w.length > 2 && !STOP.has(w))

/** Items of the same kind near in difficulty, nearest first on both sides, out to `reach` rows away. */
export function* near(d: Data, i: number, reach: number): Generator<number> {
  const a = d.from[kindOf(d, i)], b = d.from[kindOf(d, i) + 1]
  for (let step = 1; step <= reach; step++) {
    if (i - step >= a) yield i - step
    if (i + step < b) yield i + step
  }
}

/** The meaning of an item among those of others near it in difficulty: for a word, of the same part of speech.
 * None shares a word with the answer or with another choice, or is written or read the same. */
export function meaningChoices(d: Data, i: number, seed: number): Choices {
  const me = shown(d, i), mine = new Set(said(me.gloss))
  const pos = me.kind === WORD ? d.index.w.p[me.row] : ''
  const mySeq = me.kind === WORD ? d.index.w.id[me.row].split(':')[0] : ''
  const pick = (strict: boolean): string[] => {
    const pool: number[] = []
    for (const j of near(d, i, strict ? 250 : 2000)) {
      const o = shown(d, j)
      if (strict && me.kind === WORD && d.index.w.p[o.row] !== pos) continue
      if (o.form === me.form || (me.kind === WORD && d.index.w.id[o.row].split(':')[0] === mySeq)) continue
      if (o.gloss === me.gloss || said(o.gloss).some(w => mine.has(w))) continue
      if (me.readings.length && o.readings.some(r => me.readings.includes(r))) continue
      pool.push(j)
      if (pool.length >= 40) break
    }
    const out: string[] = [], used = new Set<string>()
    for (const j of shuffled(pool, seed)) {
      const g = shown(d, j).gloss, words = said(g)
      if (words.some(w => used.has(w)) || out.includes(g)) continue
      out.push(g); for (const w of words) used.add(w)
      if (out.length === N - 1) break
    }
    return out
  }
  let wrong = pick(true)
  if (wrong.length < N - 1) wrong = pick(false)
  return place(me.gloss, wrong, seed)
}

const VOICED: Record<string, string> = {}
for (const [a, b] of ['かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'ちじ', 'つず', 'てで', 'とど', 'はば', 'ひび', 'ふぶ', 'へべ', 'ほぼ'].map(p => [...p])) { VOICED[a] = b; VOICED[b] ??= a }
const O_ROW = 'おこそとのほもよろごぞどぼぽょ', U_ROW = 'うくすつぬふむゆるぐずぶぷゅ', E_ROW = 'えけせてねへめれげぜでべぺ'
const HARD = 'かきくけこさしすせそたちつてとぱぴぷぺぽ'

/** Readings one slip away from a reading: a long vowel for a short one, a voiced sound for an unvoiced one, a small
 * っ more or less, ゅ for ょ. The mistakes the test's reading questions are made of. */
export function nearMisses(reading: string): string[] {
  const c = [...reading], out = new Set<string>()
  const put = (at: number, drop: number, ...add: string[]) => out.add([...c.slice(0, at), ...add, ...c.slice(at + drop)].join(''))
  const among = (row: string, ch: string | undefined) => !!ch && row.includes(ch)
  c.forEach((ch, i) => {
    const prev = c[i - 1], next = c[i + 1]
    if (ch === 'う' && among(O_ROW + U_ROW, prev) && prev !== 'う') put(i, 1)                    // こう → こ
    if (among(O_ROW + 'ゅ', ch) && ch !== 'お' && next !== 'う' && next !== 'お') put(i + 1, 0, 'う')     // こ → こう
    if (ch === 'い' && among(E_ROW, prev)) put(i, 1)                                           // せい → せ
    if (among(E_ROW, ch) && ch !== 'え' && next && next !== 'い') put(i + 1, 0, 'い')             // せ → せい
    if (ch === 'っ') { put(i, 1); put(i, 1, 'つ') }                                             // がっ → が, がつ
    if ('つくちき'.includes(ch) && i > 0 && among(HARD, next)) put(i, 1, 'っ')                   // がくこ → がっこ
    if (VOICED[ch]) put(i, 1, VOICED[ch])                                                      // か → が
    if (ch === 'ゅ') put(i, 1, 'ょ')
    if (ch === 'ょ') put(i, 1, 'ゅ')
  })
  out.delete(reading)
  return [...out]
}

/** A kanji's readings as one line: the first on reading and the first kun reading, あ.う as あ(う). */
export function kanjiReadings(d: Data, row: number): string {
  const on = d.index.k.on[row].split(',')[0], kun = d.index.k.kun[row].split(',')[0]
  return [on, kun.replace(/\.(.+)$/, '($1)')].filter(Boolean).join('　')
}

/** The reading among three wrong ones. For a word, readings a slip away from the right one, and failing that the
 * readings of other words; none is a reading the word does have. For a kanji, the readings of other kanji that
 * share none with it. */
export function readingChoices(d: Data, i: number, seed: number): Choices {
  const me = shown(d, i)
  if (me.kind === KANJI) {
    const mine = new Set(me.readings.map(r => toHiragana(r.replace('.', ''))))
    const right = kanjiReadings(d, me.row), pool: string[] = []
    for (const j of near(d, i, 400)) {
      const o = shown(d, j), line = kanjiReadings(d, o.row)
      if (o.readings.some(r => mine.has(toHiragana(r.replace('.', '')))) || pool.includes(line) || line === right) continue
      pool.push(line)
      if (pool.length >= 30) break
    }
    return place(right, shuffled(pool, seed).slice(0, N - 1), seed)
  }
  const right = me.readings[0], has = new Set(me.readings)
  const wrong = shuffled(nearMisses(right).filter(r => !has.has(r)), seed).slice(0, N - 1)
  if (wrong.length < N - 1) {
    // too short to be changed three ways: the readings of other words, as long as this one
    for (const j of near(d, i, 600)) {
      const r = shown(d, j).readings[0]
      if (!r || has.has(r) || wrong.includes(r) || Math.abs([...r].length - [...right].length) > 1) continue
      wrong.push(r)
      if (wrong.length === N - 1) break
    }
  }
  return place(right, wrong, seed)
}

/** The answer at a place fixed by the seed, among the wrong ones. */
export function place(right: string, wrong: string[], seed: number): Choices {
  const answer = Math.floor(rng(seed ^ 0x5bd1e995)() * (wrong.length + 1))
  return { options: [...wrong.slice(0, answer), right, ...wrong.slice(answer)], answer }
}

/** A seed for the choices of an item, new each time it is asked: the same question is not answered by position. */
export const choiceSeed = (i: number, asked: number, seed: number) => Math.floor(hash(i * 31 + asked, seed) * 2 ** 32)
