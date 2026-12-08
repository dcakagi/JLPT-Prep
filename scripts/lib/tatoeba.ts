// Example sentences from Tatoeba (https://tatoeba.org, CC BY 2.0 FR).
//
// Four of its exports are used. The sentences, Japanese and English, and which is a translation of which. The
// transcriptions: every Japanese sentence with its furigana, [場所|ば|しょ], many checked by a person. And the
// index made for WWWJDIC (https://www.edrdg.org/wiki/index.php/Sentence-Dictionary_Linking): for 150,000 of the
// sentences, the dictionary word behind each word in it, by hand. That index is what makes the examples real
// examples of a given word and not of something written the same. Only a word the index has no sentence for is
// looked for in the text of all the sentences, where its letters and its furigana are enough to tell it by.
import { execFileSync } from 'node:child_process'
import { hasKanji, isKanji, REPEAT, toHiragana } from '../../src/core/ja.ts'
import type { Sentence } from '../../src/data/types.ts'
import { bunzip } from './fetch.ts'
import { tokens } from './freq.ts'
import { odd, type JWord } from './jmdict.ts'
import type { WordCard } from './words.ts'

/** One word of an indexed sentence. head: the dictionary form; form: as it is in the sentence; good: marked in
 * the index as a checked example of the word; from, to: where it is in the sentence, when found. */
export type Token = { head: string; reading?: string; ref?: string; sense?: number; form: string; good: boolean; seq?: string; from?: number; to?: number }
export type Sent = { id: number; ja: string; furi?: string; reviewed: boolean; en: string; tokens: Token[]; indexed: boolean }

/** A line of the index: 彼(かれ)[01] は 嬉しい{うれしかった} 為る(する){する}~ が(#2028930)[01] */
export function parseIndex(line: string): Token[] {
  const out: Token[] = []
  for (const el of line.trim().split(/\s+/)) {
    const m = /^([^\s(\[{~]+)(?:\(([^)]*)\))?(?:\[(\d+)\])?(?:\{([^}]*)\})?(~)?$/.exec(el)
    if (!m) continue
    const [, head, paren, sense, form, good] = m
    out.push({
      head, form: form ?? head, good: !!good,
      ...(paren?.startsWith('#') ? { ref: paren.slice(1) } : paren ? { reading: paren } : {}),
      ...(sense && { sense: +sense }),
    })
  }
  return out
}

/** Which dictionary entries a word of the index may be. The index names a word by its first spelling, with a
 * reading where its makers saw that this was not enough; a word named in kana is one the dictionary has in kana
 * first. */
export function candidates(words: JWord[]): (t: Token) => JWord[] {
  const byKanji = new Map<string, JWord[]>(), byKana = new Map<string, JWord[]>(), byId = new Map<string, JWord>()
  const add = (m: Map<string, JWord[]>, k: string, w: JWord) => { const l = m.get(k); if (l) l.push(w); else m.set(k, [w]) }
  for (const w of words) {
    byId.set(w.id, w)
    for (const j of w.kanji) add(byKanji, j.text, w)
    for (const k of w.kana) add(byKana, k.text, w)
  }
  const memo = new Map<string, JWord[]>()
  return t => {
    if (t.ref) { const w = byId.get(t.ref); return w ? [w] : [] }
    const key = `${t.head}\t${t.reading ?? ''}`
    let found = memo.get(key)
    if (found) return found
    if (hasKanji(t.head)) {
      found = byKanji.get(t.head) ?? []
      if (t.reading) found = found.filter(w => w.kana.some(k => k.text === t.reading))
    } else {
      const all = byKana.get(t.head) ?? []
      found = all.filter(w => w.kanji.every(j => odd(j.tags)))
      if (!found.length) found = all.filter(w => w.sense[0]?.misc.includes('uk'))
      if (!found.length) found = all
    }
    memo.set(key, found)
    return found
  }
}

/** How a stretch of a sentence is read, from its transcription: 吐いて in …[吐|は]いて… is はいて. */
export function readingOf(furi: string, from: number, to: number): string {
  let at = 0, out = ''
  for (const m of furi.matchAll(/\[([^|\]]*)\|([^\]]*)\]|([^\[])/g)) {
    const base = m[1] ?? m[3], n = base.length
    if (at < to && at + n > from) out += m[1] !== undefined ? m[2].split('|').join('') : base
    at += n
  }
  return toHiragana(out)
}

/** Whether an entry is read as the sentence reads the word: wholly, or for a word that is inflected there, up to
 * its ending (吐く read は… is はく, not つく). */
function readAs(w: JWord, t: Token, reading: string): boolean {
  return w.kana.some(k => {
    const kana = toHiragana(k.text)
    if (t.form === t.head) return kana === reading
    let same = 0
    while (same < kana.length && kana[same] === reading[same]) same++
    return same >= Math.max(1, kana.length - 2)
  })
}

/** The one entry among several that a word of a sentence is, or none: the one read as the sentence reads it; of
 * those, the one in which that spelling is common; of those, the one in the word lists; of those, the one that
 * has that spelling first. */
export function choose(found: JWord[], t: Token, furi: string | undefined, listed: Set<string>): string | undefined {
  let left = found
  const narrow = (keep: (w: JWord) => boolean) => { if (left.length > 1) { const some = left.filter(keep); if (some.length) left = some } }
  if (furi && t.from !== undefined && t.to !== undefined) { const r = readingOf(furi, t.from, t.to); narrow(w => readAs(w, t, r)) }
  narrow(w => [...w.kanji, ...w.kana].some(f => f.text === t.head && f.common && !odd(f.tags)))
  narrow(w => listed.has(w.id))
  narrow(w => (w.kanji[0] ?? w.kana[0]).text === t.head)
  return left.length === 1 ? left[0].id : undefined
}

/** The entry a word of a sentence is. The index says, by spelling and at times by reading. Where the reading it
 * gives is not how a person has marked the sentence as read, the person is believed: the index is older than some
 * entries. It has 吐く as つく throughout, and the dictionary now has 吐く read はく as a word of its own. */
export function entryOf(among: (t: Token) => JWord[], t: Token, furi: { text: string; reviewed: boolean } | undefined, listed: Set<string>): string | undefined {
  let found = among(t)
  if (furi?.reviewed && t.reading && !t.ref && t.from !== undefined && t.to !== undefined) {
    const read = readingOf(furi.text, t.from, t.to)
    if (!found.some(w => readAs(w, t, read))) {
      const others = among({ ...t, reading: undefined }).filter(w => readAs(w, t, read))
      if (others.length) found = others
    }
  }
  return found.length === 1 ? found[0].id : found.length ? choose(found, t, furi?.text, listed) : undefined
}

/** A transcription without its furigana: [場所|ば|しょ]とか is 場所とか. */
export const plain = (furi: string) => furi.replace(/\[([^|\]]*)\|[^\]]*\]/g, '$1')

const lines = (file: string) => bunzip(file).split('\n')

export type TatoebaFiles = { index: string; jpn: string; eng: string; links: string; furigana: string }

/** The Japanese sentences that have an English translation. Those in the index come with their words resolved
 * and placed; the others, added to Tatoeba since, come without words and only if their furigana fits.
 * listed: the entries of the word lists, which settle what is otherwise open. */
export function loadTatoeba(files: TatoebaFiles, words: JWord[], listed: Set<string>): Sent[] {
  const ja = new Map<number, string>()
  for (const l of lines(files.jpn)) { const [id, , text] = l.split('\t'); if (text) ja.set(+id, text) }
  const linked = new Map<number, number[]>()
  for (const l of lines(files.links)) { const [a, b] = l.split('\t'); if (b && ja.has(+a)) { const to = linked.get(+a); if (to) to.push(+b); else linked.set(+a, [+b]) } }
  const index = new Map<number, [en: number, text: string]>()
  const wanted = new Set<number>()
  for (const l of execFileSync('sh', ['-c', 'bzip2 -dc "$0" | tar -xOf -', files.index], { maxBuffer: 1 << 30 }).toString('utf8').split('\n')) {
    const [id, en, text] = l.split('\t')
    if (!text || !ja.has(+id)) continue
    index.set(+id, [+en, text])
    if (+en > 0) wanted.add(+en)
  }
  for (const to of linked.values()) for (const e of to) wanted.add(e)
  const eng = new Map<number, string>()
  for (const l of lines(files.eng)) { const [id, , text] = l.split('\t'); if (text && wanted.has(+id)) eng.set(+id, text) }
  // a transcription a person has checked carries their name; where a sentence has both, that one is kept
  const furi = new Map<number, { text: string; reviewed: boolean }>()
  for (const l of lines(files.furigana)) {
    const [id, , , user, text] = l.split('\t')
    if (!text) continue
    const had = furi.get(+id)
    if (!had || (!had.reviewed && user)) furi.set(+id, { text, reviewed: !!user })
  }

  const among = candidates(words)
  const out: Sent[] = []
  for (const [id, jaText] of ja) {
    const row = index.get(id)
    // the translation the index was made with, else another
    const en = (row && eng.get(row[0])) ?? (linked.get(id) ?? []).map(e => eng.get(e)).find(Boolean)
    if (!en) continue
    const f = furi.get(id)
    const ok = f && plain(f.text) === jaText
    if (!row && !ok) continue
    const tokens = row ? parseIndex(row[1]) : []
    let at = 0
    for (const t of tokens) {
      const found = jaText.indexOf(t.form, at)
      if (found >= 0) { t.from = found; t.to = found + t.form.length; at = t.to }
      t.seq = entryOf(among, t, ok ? f : undefined, listed)
    }
    out.push({ id, ja: jaText, en, tokens, indexed: !!row, ...(ok && { furi: f.text }), reviewed: !!ok && f.reviewed })
  }
  return out
}

const sig = (text: string) => [...text].filter(ch => isKanji(ch) || ch === REPEAT).join('')

/** How many indexed sentences have each dictionary entry: how common a word is, counted by which word it is and
 * not by how it is written. Under the entry's number, in all; under its number, a tab and the kanji it is written
 * with there (none: in kana), in that spelling: ほか is common, but seldom written 外. */
export function entryCounts(sents: Sent[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const s of sents) {
    const keys = new Set<string>()
    for (const t of s.tokens) if (t.seq) keys.add(t.seq).add(`${t.seq}\t${sig(t.form)}`)
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return counts
}

export type ExampleNotes = { none: WordCard[]; perLevel: Record<number, [have: number, of: number]>; kept: number; reviewed: number; searched: WordCard[] }

const KATAKANA = /^[ァ-ヺー]+$/, HIRAGANA = /^[ぁ-ゖー]+$/, KANA = /[ぁ-ゖァ-ヺー]/

/** What to look for in the text of a sentence, for a word the index has no sentence of: the word as it is
 * written, or its stems if it is inflected. None for what cannot be told from other text by its letters alone:
 * short words in hiragana, and inflected ones. */
export function needles(c: WordCard): string[] {
  if (c.readings.length) return tokens(c.form, c.tags)
  if (KATAKANA.test(c.form)) return c.form.length > 1 ? [c.form] : []
  return HIRAGANA.test(c.form) && c.form.length >= 4 && tokens(c.form, c.tags).length === 1 ? [c.form] : []
}

const A_ROW = 'わかがさたなばまら', I_ROW = 'いきぎしちにびみり', AFTER_NOUN = 'はがをにでとのもへやか、。，．！？!?」』）)だ'

/** Whether what follows a stem is an ending of the word, as far as its commonest endings go (ます, ない, て, た):
 * 盛り in 盛り上がる is not 盛る. */
function ends(c: WordCard, needle: string, rest: string): boolean {
  if (needle === c.form || c.tags.includes('adj-i')) return true
  const last = needle.at(-1)!, next = rest[0] ?? ' '
  if (c.tags.some(p => p === 'vs-i' || p === 'vs-s')) return 'しすさせ'.includes(next)
  const ichidan = c.tags.some(p => p === 'v1' || p === 'v1-s')
  if ('てたでだ'.includes(next)) return ichidan || 'っんいし'.includes(last)
  if (next === 'ま') return ichidan || I_ROW.includes(last)
  if (/^な[いかくけ]/.test(rest)) return ichidan || A_ROW.includes(last)
  return false
}

/** Whether the text of a sentence has a card's word at a place, as far as letters and furigana can tell.
 * A word in kanji must be read there as the card is read, and if inflected, be followed by an ending. One of a
 * single kanji must stand alone, in a sentence whose furigana a person has checked: 田 is not in 田中 or 田んぼ,
 * and 外 is read そと or ほか. One in katakana must not be part of a longer one: バン is not in バンド. */
export function isAt(c: WordCard, needle: string, s: { ja: string; furi?: string; reviewed?: boolean }, at: number): boolean {
  const end = at + needle.length, before = s.ja[at - 1] ?? '', after = s.ja[end] ?? ''
  if (!c.readings.length) return !KATAKANA.test(needle) || (!KATAKANA.test(before || ' ') && !KATAKANA.test(after || ' '))
  if (!s.furi || !ends(c, needle, s.ja.slice(end))) return false
  if ([...needle].filter(isKanji).length === 1) {
    if (!s.reviewed || isKanji(before)) return false
    if (needle === c.form && !KANA.test(needle) && after && !AFTER_NOUN.includes(after)) return false
  }
  const read = readingOf(s.furi, at, end)
  return c.readings.some(r => {
    const kana = toHiragana(r)
    if (needle === c.form) return kana === read
    let same = 0
    while (same < kana.length && kana[same] === read[same]) same++
    return same >= Math.max(1, kana.length - Math.max(1, c.form.length - needle.length))
  })
}

const KEEP = 4

/** The best few sentences for each card. Best: a checked example of the word; short but not a fragment; furigana
 * checked by a person; written as the card is; and with no other word harder than the card's own level, so that
 * the sentence can be read by who is learning the word. `curated` are the sentences JMdict itself gives per entry. */
export function pickExamples(cards: WordCard[], sents: Sent[], curated: Map<string, Set<number>>): { examples: Map<string, Sentence[]>; notes: ExampleNotes } {
  const bySeq = new Map<string, WordCard[]>()
  for (const c of cards) { const l = bySeq.get(c.seq); if (l) l.push(c); else bySeq.set(c.seq, [c]) }
  const level = new Map<string, number>()      // the easiest level a word is listed at; unlisted words have none
  for (const [seq, l] of bySeq) level.set(seq, Math.max(...l.map(c => c.level)))

  /** The card of an entry that a word in a sentence is: the one written as it is there. */
  const cardOf = (t: Token): WordCard | undefined => {
    const all = bySeq.get(t.seq ?? '')
    if (!all) return undefined
    if (all.length === 1) return all[0]
    const want = sig(t.form) || sig(t.head)
    return all.find(c => sig(c.form) === want) ?? all.find(c => sig(c.form) === sig(t.head)) ?? all.find(c => !c.readings.length) ?? all[0]
  }

  type Cand = { s: Sent; t: Token; score: number; other?: boolean }     // other: not written as the card is
  const cands = new Map<string, Cand[]>()
  for (const s of sents) {
    const n = [...s.ja].length
    if (n < 5 || n > 60 || s.en.length > 160) continue
    const seen = new Set<string>()
    for (const t of s.tokens) {
      const card = cardOf(t)
      if (!card || seen.has(card.id)) continue
      let harder = 0
      for (const o of s.tokens) {
        if (o === t || !o.seq || o.seq === t.seq) continue
        const l = level.get(o.seq)
        if (l !== undefined && l < card.level) harder += card.level - l
      }
      const other = card.readings.length > 0 && sig(t.form) !== sig(card.form)
      // written in other kanji, it is another spelling of the word and no example of this one: 空ける for 開ける
      if (other && sig(t.form)) continue
      seen.add(card.id)
      const score = (curated.get(card.seq)?.has(s.id) ? 6 : 0) + (t.good ? 3 : 0) + (s.reviewed ? 2 : 0) + (t.from !== undefined ? 2 : -4)
        + (card.readings.length ? (other ? -6 : 2) : 0)
        - (n < 8 ? (8 - n) * 0.7 : n > 28 ? (n - 28) * 0.25 : 0) - 1.5 * harder
      const list = cands.get(card.id)
      if (list) list.push({ s, t, score, other }); else cands.set(card.id, [{ s, t, score, other }])
    }
  }

  // for a card the index has nothing for, the sentences whose text has it; but not for the rarer of two words
  // written the same (外 read ほか beside 外 read そと), which furigana, often a machine's, is not enough to tell
  const commonest = new Map<string, number>()
  for (const c of cards) commonest.set(c.form, Math.max(commonest.get(c.form) ?? 0, c.freq))
  const lost = cards.filter(c => !cands.has(c.id) && c.freq === commonest.get(c.form))
  const starts = new Map<string, [WordCard, string][]>()
  for (const c of lost) for (const needle of needles(c)) { const l = starts.get(needle[0]); if (l) l.push([c, needle]); else starts.set(needle[0], [[c, needle]]) }
  const searched = new Set<string>()
  for (const s of sents) {
    const n = [...s.ja].length
    if (n < 5 || n > 60 || s.en.length > 160) continue
    const seen = new Set<string>()
    for (let i = 0; i < s.ja.length; i++) for (const [card, needle] of starts.get(s.ja[i]) ?? []) {
      if (seen.has(card.id) || !s.ja.startsWith(needle, i) || !isAt(card, needle, s, i)) continue
      seen.add(card.id)
      searched.add(card.id)
      let harder = 0
      for (const o of s.tokens) { const l = level.get(o.seq ?? ''); if (l !== undefined && l < card.level) harder += card.level - l }
      const score = (s.reviewed ? 2 : 0) + (s.indexed ? 1 : 0) - (n < 8 ? (8 - n) * 0.7 : n > 28 ? (n - 28) * 0.25 : 0) - 1.5 * harder
      const t: Token = { head: card.form, form: needle, good: false, from: i, to: i + needle.length }
      const list = cands.get(card.id)
      if (list) list.push({ s, t, score }); else cands.set(card.id, [{ s, t, score }])
    }
  }

  const examples = new Map<string, Sentence[]>()
  const notes: ExampleNotes = { none: [], perLevel: {}, kept: 0, reviewed: 0, searched: cards.filter(c => searched.has(c.id)) }
  for (const c of cards) {
    const per = notes.perLevel[c.level] ??= [0, 0]
    per[1]++
    const list = (cands.get(c.id) ?? []).sort((a, b) => b.score - a.score || a.s.id - b.s.id)
    const kept: Cand[] = []
    const fits = (x: Cand) => !kept.some(k => k.s.en === x.s.en || k.s.ja === x.s.ja || k.s.ja.slice(0, 8) === x.s.ja.slice(0, 8))
    // one for each sense first, then the best of the rest
    for (const x of list) if (kept.length < KEEP && !x.other && x.t.sense !== undefined && !kept.some(k => k.t.sense === x.t.sense) && fits(x)) kept.push(x)
    for (const x of list) if (kept.length < KEEP && !kept.includes(x) && fits(x)) kept.push(x)
    if (!kept.length) { notes.none.push(c); continue }
    per[0]++
    kept.sort((a, b) => b.score - a.score)
    notes.kept += kept.length
    notes.reviewed += kept.filter(k => k.s.reviewed).length
    examples.set(c.id, kept.map(({ s, t }): Sentence => t.from !== undefined ? [s.furi ?? s.ja, s.en, s.id, t.from, t.to] : [s.furi ?? s.ja, s.en, s.id]))
  }
  return { examples, notes }
}
