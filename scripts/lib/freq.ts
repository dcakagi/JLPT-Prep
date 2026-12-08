// How often a word, or a kanji, is met in text, from wordfreq's list.
//
// wordfreq counts tokens as MeCab cuts them, and MeCab cuts an inflected word into a stem and endings: 食べる is
// met as 食べる (8.3e-5) and far more often as 食べ (2.9e-4) before ます, た, て. So a verb or an adjective is counted
// by all the stems it is cut into, each with the kana that follows the unchanging part.
import { hasKanji, isKanji } from '../../src/core/ja.ts'

/** The last kana of a dictionary form, and the kana its inflected stems end in. */
const GODAN: Record<string, string> = {
  う: 'いわっえおう', く: 'きかいけこく', ぐ: 'ぎがいげごぐ', す: 'しさせそす', つ: 'ちたってとつ',
  ぬ: 'になんねのぬ', ぶ: 'びばんべぼぶ', む: 'みまんめもむ', る: 'りらっれろる',
}

/** The tokens a word is met as, given its parts of speech (JMdict's tags of its first sense). */
export function tokens(form: string, pos: string[]): string[] {
  const last = form.at(-1) ?? '', stem = form.slice(0, -1)
  if (!stem) return [form]
  if (pos.some(p => p === 'v1' || p === 'v1-s') && last === 'る') return [form, stem]
  if (pos.some(p => p.startsWith('v5')) && GODAN[last]) return [...new Set([...GODAN[last]].map(k => stem + k))]
  if (pos.includes('adj-i') && last === 'い') return [form, stem + 'く', stem + 'かっ', stem + 'けれ', stem + 'さ']
  if (pos.some(p => p === 'vs-i' || p === 'vs-s') && form.endsWith('する')) return [form, form.slice(0, -2)]
  if (pos.includes('vk') && form.endsWith('来る')) return [form, form.slice(0, -1)]
  return [form]
}

const LONGEST = 8, TOGETHER = 0.3

/** A word in kana cannot be counted by its stems: those of どく are どこ, どき, どい, which are other words. It is
 * counted in its dictionary form, times how often a word is met in any form for each time in that one: the
 * middle value among the words of the lists written in kanji (254 verbs like 食べる, 542 like 書く, 149 adjectives). */
const ALL_FORMS = { ichidan: 5, godan: 4.5, adjective: 1.4 }
function allForms(form: string, pos: string[]): number {
  const last = form.at(-1) ?? ''
  if (pos.some(p => p === 'v1' || p === 'v1-s') && last === 'る') return ALL_FORMS.ichidan
  if (pos.some(p => p.startsWith('v5')) && GODAN[last]) return ALL_FORMS.godan
  if (pos.includes('adj-i') && last === 'い') return ALL_FORMS.adjective
  return 1
}

/** counted: how often a word is met, as the list counts it; none where it is not in the list.
 * of: the same, and an estimate from its pieces where it is not in the list. kanji: each kanji's share of all kanji. */
export type Freq = { counted: (form: string, pos?: string[]) => number; of: (form: string, pos?: string[]) => number; kanji: Map<string, number> }

export function frequencies(words: Map<string, number>): Freq {
  // a kanji's share of all kanji written: each token as often as it is met, each kanji as often as it is in it
  const kanji = new Map<string, number>()
  let total = 0
  for (const [w, f] of words) for (const ch of w) if (isKanji(ch)) { kanji.set(ch, (kanji.get(ch) ?? 0) + f); total += f }
  for (const [ch, f] of kanji) kanji.set(ch, f / total)
  /** A word the list does not have is one MeCab cuts in pieces (誕生日 is 誕生 and 日; かもしれない is かも, しれ, ない).
   * Cut it the likeliest way, each piece as likely as it is common; then the pieces together as wordfreq takes
   * them, 1/f = Σ 1/f of each, and a factor for each cut, as the pieces are met apart more often than together.
   * An estimate, no more. */
  const pieces = (form: string): number => {
    const n = form.length
    const best = new Float64Array(n + 1).fill(-Infinity), cut = new Int32Array(n + 1)
    best[0] = 0
    for (let end = 1; end <= n; end++) for (let start = Math.max(0, end - LONGEST); start < end; start++) {
      const f = words.get(form.slice(start, end))
      if (f && best[start] + Math.log(f) > best[end]) { best[end] = best[start] + Math.log(f); cut[end] = start }
    }
    if (best[n] === -Infinity) return 0
    let over = 0, cuts = -1
    for (let end = n; end > 0; end = cut[end]) { over += 1 / words.get(form.slice(cut[end], end))!; cuts++ }
    return cuts < 1 ? 0 : TOGETHER ** cuts / over
  }
  const counted = (form: string, pos: string[] = []) => hasKanji(form)
    ? tokens(form, pos).reduce((a, t) => a + (words.get(t) ?? 0), 0)
    : (words.get(form) ?? 0) * allForms(form, pos)
  return { counted, of: (form, pos) => counted(form, pos) || pieces(form), kanji }
}
