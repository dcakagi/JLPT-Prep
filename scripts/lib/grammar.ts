// Grammar points from hanabira.org's lessons (CC BY 4.0), and the real sentences each is found in.
//
// A point's title names its pattern: "Noun を はじめとして (Noun wo hajime to shite)", "～か～ないかのうちに",
// "A。それなら B。". What is Japanese in it is what a sentence must have, in that order; the rest stands for other
// words. A sentence is cut into words by a tokeniser first, and a pattern is found only where its pieces begin and
// end with a word: まい is not in おしまい, nor ぶった in かぶった. Each lesson has four example sentences of its
// own. A pattern found in most of them is one the title describes well enough to look for; and how its pieces are
// used there (as which parts of speech, after what) is how they must be used in a real sentence for it to count.
import { isKanji, toHiragana } from '../../src/core/ja.ts'
import type { Sentence } from '../../src/data/types.ts'
import { bare } from '../../src/quiz/cloze.ts'
import type { Prose } from './kyoto.ts'
import { readingOf } from './tatoeba.ts'

/** A lesson, as in hanabira's files. */
export type Point = { title: string; short_explanation: string; long_explanation?: string; formation?: string; examples: { jp: string; en: string }[] }

/** A word as the tokeniser (kuromoji, with the IPA dictionary) gives it. */
export type Morph = { surface_form: string; basic_form: string; pos: string; pos_detail_1: string; pos_detail_2?: string; conjugated_type: string; conjugated_form: string; reading?: string }
export type Tokenise = (text: string) => Morph[]

// --- titles -----------------------------------------------------------------------------------------------------

const tidy = (title: string) => {
  let t = title.replace(/[〜~]/g, '～').replace(/（/g, '(').replace(/）/g, ')').replace(/　/g, ' ').replace(/／/g, '/').replace(/＋/g, '+')
  // the romaji, in brackets: (Noun wo hajime to shite), (kagiri (wa)). What is in brackets in Japanese stays.
  for (let before = ''; before !== t;) { before = t; t = t.replace(/\([^()]*\)/g, m => /[A-Za-z]/.test(m) ? '' : m) }
  return t.replace(/な-adjective/g, 'な-Adjective').replace(/文(?=\s*[A-Z])/g, '')
}

/** The pieces a sentence must have, in order, for one way of writing a pattern. */
function pieces(side: string): string[] {
  return side
    .replace(/\([^()]*\)/g, '|')                    // what may be left out: 限り(は); and what stands for a word: （場所）
    .replace(/[いな]-Adjective/g, '|')
    .replace(/Verb\s*る/g, '|')                      // "Verb る 前に": a verb as the dictionary has it, then 前に
    .replace(/[^\s+ぁ-ゖァ-ヺー一-鿿々]/g, '|')
    .replace(/[\s+]/g, '')
    .split('|').filter(Boolean)
}

/** A title as a pattern. pat: as shown and as it is known by; alts: the ways it is found in a sentence, each a
 * list of pieces; open: it begins with other words, so that what comes before its first piece is part of it. */
export function parseTitle(title: string): { pat: string; alts: string[][]; open: boolean } {
  const t = tidy(title)
  let pat = t.replace(/\s*\+\s*/g, ' ')
    .replace(/([A-Za-z0-9])(?=[ぁ-ゖァ-ヺ一-鿿])/g, '$1 ').replace(/([ぁ-ゖァ-ヺ一-鿿])(?=[A-Z])/g, '$1 ')
    .replace(/\s+/g, ' ').replace(/(?<=[^\x20-\x7e]) (?=[^\x20-\x7e])/g, '').replace(/ ?\/ ?/g, ' / ').trim()
  if (/^[A-Z]\b/.test(pat)) pat = pat.replace(/。$/, '')
  const sides = t.split('/')
  const alts = [pieces(sides[0])]
  for (const side of sides.slice(1)) {
    // "く する/なる": the second names only what changes, and stands in the place of the last word of the first
    if (!/[A-Za-z～]/.test(side) && alts[0].length) alts.push(pieces(sides[0].trim().replace(/\S+$/, '') + side))
    else alts.push(pieces(side))
  }
  const seen = new Set<string>()
  return {
    pat, open: !/^[ぁ-ゖァ-ヺ一-鿿]/.test(pat),
    alts: alts.filter(a => a.length && !seen.has(a.join('|')) && seen.add(a.join('|'))),
  }
}

/** What a pattern is made of, to tell whether two titles name the same one: its pieces, and between them what
 * kind of word. "Verb ように" and "～ように" are one; "Verb がてら" and "Noun がてら" are two. */
function shape(pat: string): string[] {
  const out: string[] = []
  const t = pat.split(' / ')[0].replace(/[いな]-Adjective/g, m => ` ${m[0]}-ADJ `).replace(/Noun\d?/g, ' NOUN ').replace(/Verb/g, ' VERB ').replace(/\b[A-Z]\b/g, ' ～ ').replace(/～/g, ' ～ ')
  for (const part of t.split(/\s+/).filter(Boolean)) {
    if (/^(?:.-ADJ|NOUN|VERB|～)$/.test(part)) { if (out.at(-1) !== '～' || part !== '～') out.push(part) }
    else if (out.length && !/^(?:.-ADJ|NOUN|VERB|～)$/.test(out.at(-1)!)) out[out.length - 1] += part
    else out.push(part)
  }
  while (out.at(-1) === '～' || out.at(-1) === '。') out.pop()
  if (out.length) out[out.length - 1] = out[out.length - 1].replace(/。$/, '')
  return out
}
const HOLE = /^(?:.-ADJ|NOUN|VERB|～)$/
export function same(a: string, b: string): boolean {
  if (a === b) return true
  const x = shape(a), y = shape(b)
  return x.length === y.length && x.some(p => !HOLE.test(p)) && x.every((p, i) => p === y[i] || (HOLE.test(p) && HOLE.test(y[i]) && (p === '～' || y[i] === '～')))
}

/** The meaning in a few words, to choose among: what the explanation gives in quotes, or all of it. */
export function shortMeaning(explained: string): string {
  const quoted = [...explained.matchAll(/(?<![A-Za-z])['‘]((?:[^'‘’]|['’](?=[A-Za-z]))+?)['’](?![A-Za-z])|[“"]([^”"]+)[”"]/g)]
    .map(m => (m[1] ?? m[2]).trim().replace(/[,.;:]+$/, '')).filter(q => q.length > 1)
  const said = quoted.length ? [...new Set(quoted)].slice(0, 4).join('; ') : explained.trim().replace(/\.$/, '')
  if (said.length <= 96) return said
  const cut = said.slice(0, 96), stop = Math.max(cut.lastIndexOf('; '), cut.lastIndexOf(', '))
  return stop > 40 ? cut.slice(0, stop) : cut.replace(/\s+\S*$/, '') + '…'
}

// --- words of a sentence ----------------------------------------------------------------------------------------

/** A word of a sentence. forms: what it may be read as in a pattern: itself, or the other shape of the copula
 * (好きでした has the だった of a pattern); lead: what it may be read as where a piece begins with it (読んで has the
 * て of a pattern, 行こう the よう, 読まれる the られる); base: as the dictionary has it, which a piece may end with
 * (かねます has かねる), and leadBase where it is all of the piece (呼ばれた has られる). pos: its part of speech; cls: what
 * kind of word it is to a pattern that follows it; att: the same more finely, with the form a verb or adjective is
 * in (行か, 行き, 行く and 行った are four), which is what tells apart the patterns that could follow it;
 * after: what it makes of a piece that ends before it: a noun, if it is a particle that follows nouns (its
 * letters), or a verb still being inflected, if it is an ending ("aux"); open: whether it can be inflected on. */
export type Tok = { at: number; s: string; forms: string[]; lead: string[]; base: string[]; leadBase: string[]; pos: string; cls: string; att: string; after: string; open: boolean }

const VOICED: Record<string, string> = { て: 'で', で: 'て', た: 'だ', だ: 'た', たら: 'だら', だら: 'たら', たり: 'だり', だり: 'たり' }
const COPULA: Record<string, string> = { です: 'だ', でし: 'だっ', でしょ: 'だろ', だ: 'です', だっ: 'でし', だろ: 'でしょ' }
/** The endings of the passive and the causative, which are one word after 食べ and another after 読ま. */
const VOICE: Record<string, string> = { れる: 'られる', られる: 'れる', せる: 'させる', させる: 'せる' }
const AFTER_NOUN = new Set(['格助詞', '連体化', '副詞化'])

export function toks(morphs: Morph[]): Tok[] {
  let at = 0
  const out: Tok[] = []
  for (const m of morphs) {
    const s = m.surface_form, forms = [s], lead: string[] = [], base: string[] = [], leadBase: string[] = [], pos = `${m.pos}-${m.pos_detail_1}`
    const verbal = m.pos === '動詞' || m.pos === '形容詞' || m.pos === '助動詞'
    const cls = m.pos === '助詞' ? `助詞 ${s}` : verbal ? '用言' : m.pos === '記号' ? '^'
      : m.pos !== '名詞' ? '他' : m.pos_detail_1 === '数' || m.pos_detail_2 === '助数詞' ? '数' : '名詞'
    const after = m.pos === '助詞' && AFTER_NOUN.has(m.pos_detail_1) ? s
      : m.pos === '助動詞' || (m.pos === '動詞' && (m.pos_detail_1 === '非自立' || m.pos_detail_1 === '接尾')) ? 'aux' : ''
    const lemma = m.basic_form && m.basic_form !== '*' ? m.basic_form : s
    const att = verbal ? `用言 ${m.pos === '助動詞' && m.conjugated_type === '特殊・タ' && m.conjugated_form === '基本形' ? 'タ' : m.conjugated_form}` : cls
    // 大きく is 大き and く, so that くなる is found after it; and its く is the い of the dictionary
    if (m.pos === '形容詞' && m.conjugated_form === '連用テ接続' && s.length > 1 && s.endsWith('く')) {
      out.push({ at, s: s.slice(0, -1), forms: [s.slice(0, -1)], lead: [], base: [], leadBase: [], pos, cls, att: '用言 語幹', after, open: false },
        { at: at + s.length - 1, s: 'く', forms: ['く'], lead: [], base: ['い'], leadBase: [], pos: '形容詞-語尾', cls, att, after: '', open: true })
      at += s.length
      continue
    }
    const te = (m.pos === '助詞' && (m.pos_detail_1 === '接続助詞' || m.pos_detail_1 === '並立助詞')) || (m.pos === '助動詞' && m.conjugated_type === '特殊・タ')
    const copula = m.pos === '助動詞' && (m.conjugated_type === '特殊・デス' || m.conjugated_type === '特殊・ダ')
    if (te && VOICED[s]) lead.push(VOICED[s])
    if (copula && COPULA[s]) forms.push(COPULA[s])
    // the う of 行こう is the よう of 食べよう
    if (m.pos === '助動詞' && (lemma === 'う' || lemma === 'よう')) lead.push(s === 'う' ? 'よう' : 'う')
    if (lemma !== s) base.push(lemma)
    if (copula && COPULA[lemma]) base.push(COPULA[lemma])
    if (m.pos === '動詞' && m.pos_detail_1 === '接尾' && VOICE[lemma]) {
      lead.push(VOICE[lemma].length > lemma.length ? VOICE[lemma][0] + s : s.slice(1))
      leadBase.push(VOICE[lemma])
    }
    const open = (verbal && lemma !== s) || (m.pos === '助詞' && m.pos_detail_1 === '接続助詞' && (s === 'て' || s === 'で'))
    out.push({ at, s, forms, lead, base, leadBase, pos, cls, att, after, open })
    at += s.length
  }
  return out
}

/** Where a piece ends if it begins with word i: one past its last word; −1 if it is not there. A ない that ends
 * a piece is also the polite ません, and ありません. */
function endOf(ts: Tok[], i: number, piece: string, first = true): number {
  if (i >= ts.length) return -1
  const t = ts[i]
  if (piece === 'ない') {
    if (t.s === 'ませ' && ts[i + 1]?.s === 'ん') return i + 2
    if (t.s === 'あり' && ts[i + 1]?.s === 'ませ' && ts[i + 2]?.s === 'ん') return i + 3
  }
  for (const f of first ? [...t.base, ...t.leadBase] : t.base) if (f === piece) return i + 1
  for (const f of first ? [...t.forms, ...t.lead] : t.forms) {
    if (f === piece) return i + 1
    if (piece.startsWith(f)) { const e = endOf(ts, i + 1, piece.slice(f.length), false); if (e >= 0) return e }
  }
  return -1
}

/** A place a pattern is found. spans: its pieces, as stretches of the sentence; sig: the parts of speech of its
 * words; prev: what kind of word is before it, and att: the same with the form of that word (see Tok); next: for
 * each piece, what the word after it makes of it; comma: a comma follows; size: how many characters of the
 * sentence it covers. */
export type Hit = { spans: [from: number, to: number][]; sig: string; prev: string; att: string; next: string[]; comma: boolean; size: number }

/** How many words may lie between two pieces of a pattern. */
const GAP = 14

/** The place the pieces are found from word i on: one after the other, with words between. */
function hitAt(ts: Tok[], i: number, alt: string[], end: number): Hit | undefined {
  let e = endOf(ts, i, alt[0])
  if (e < 0) return undefined
  const at: [number, number][] = [[i, e]]
  for (const piece of alt.slice(1)) {
    let found = false
    for (let j = e + 1; j < ts.length && j <= e + GAP; j++) {
      if (ts[j - 1].pos === '記号-句点') break
      const x = endOf(ts, j, piece)
      if (x >= 0) { at.push([j, x]); e = x; found = true; break }
    }
    if (!found) return undefined
  }
  const spans = at.map(([a, b]): [number, number] => [ts[a].at, b < ts.length ? ts[b].at : end])
  return {
    spans, size: spans.reduce((n, [a, b]) => n + b - a, 0),
    sig: at.map(([a, b]) => ts.slice(a, b).map(t => t.pos).join('+')).join(' … '),
    prev: i > 0 ? ts[i - 1].cls : '^', att: i > 0 ? ts[i - 1].att : '^',
    // an ending counts only after a word left open as the piece has it: かけ in 食べかけた, not かねる in かねます
    next: at.map(([, b], k) => { const a = ts[b]?.after ?? ''; return a === 'aux' && !(ts[b - 1].open && alt[k].endsWith(ts[b - 1].s)) ? '' : a }),
    comma: ts[e]?.pos === '記号-読点',
  }
}

export function hits(ts: Tok[], alts: string[][]): Hit[] {
  const end = ts.length ? ts.at(-1)!.at + ts.at(-1)!.s.length : 0, out: Hit[] = []
  for (const alt of alts) for (let i = 0; i < ts.length; i++) { const h = hitAt(ts, i, alt, end); if (h) out.push(h) }
  return out
}

// --- patterns ---------------------------------------------------------------------------------------------------

/** A pattern to study: a lesson, or several of the same pattern at different levels, as the easiest of them.
 * own: how many of its lessons' examples it is found in, of how many; sigs, prevs: how it is used in those;
 * search: whether it is looked for in real sentences; count: how many of Tatoeba's sentences have it; also: how
 * many of the written prose looked in where those are too few.
 * atts: the forms of word it has been seen to follow, in its lessons and in real sentences (Tok.att), and how
 * many times each;
 * ex: the real sentences kept, and found: where the pattern is in each. */
export type Pattern = {
  id: string; level: number; pat: string; alts: string[][]; open: boolean
  point: Point; others: { level: number; point: Point }[]
  gloss: string; own: number; of: number; sigs: Set<string>; prevs: Set<string>; nexts: Set<string>; atts: Map<string, number>; joins: boolean; search: boolean; why?: string
  count: number; also: number; ex: Sentence[]; found: Hit[]; hx: Sentence[]
}

/** By hand, per pattern id. alts: the pieces to look for, in place of those of the title; search: look, or do not,
 * whatever the rule says; sigs, prevs: the parts of speech its words must have and the kinds of word it may
 * follow, in place of those learned; reads: how
 * its first piece must be read in the sentence's furigana (のもとで, where 下 could be した); gloss: its short
 * meaning; deny: sentences that are not examples of it: Tatoeba's by number, others by their text; prose: false
 * where it is not to be looked for in written prose, its words mostly meaning something else there (の手前 is "on
 * this side of" a gate far more often than "out of regard for"). */
export type GrammarOverrides = Record<string, { alts?: string[][]; search?: boolean; sigs?: string[]; prevs?: string[]; reads?: string; gloss?: string; deny?: (number | string)[]; prose?: boolean }>

/** A pattern's lessons merged where titles name the same pattern, each as its easiest lesson. */
export function patterns(lessons: { level: number; point: Point }[], fixes: GrammarOverrides = {}): Pattern[] {
  const parsed = lessons.map(l => ({ ...l, ...parseTitle(l.point.title) })).sort((a, b) => b.level - a.level)
  // each lesson joins the first pattern it names again, easiest first; one that could be either of two (～で, after
  // "Noun で" and "な-Adjective で") is the one about nouns or verbs
  const groups: (typeof parsed)[] = []
  for (const l of parsed) {
    const like = groups.filter(g => same(g[0].pat, l.pat))
    const g = like.find(g => g[0].pat === l.pat) ?? like.find(g => /Noun|Verb/.test(g[0].pat)) ?? like[0]
    if (g) g.push(l); else groups.push([l])
  }
  return groups.map(all => {
    const first = all[0], id = `${first.level}:${first.pat}`, fix = fixes[id]
    const alts = fix?.alts ?? [...new Map(all.flatMap(p => p.alts).map(a => [a.join('|'), a])).values()]
    return {
      id, level: first.level, pat: first.pat, alts, open: first.open, point: first.point, others: all.slice(1),
      gloss: fix?.gloss ?? shortMeaning(first.point.short_explanation),
      own: 0, of: 0, sigs: new Set<string>(), prevs: new Set<string>(), nexts: new Set<string>(), atts: new Map<string, number>(),
      joins: /^[A-Z]。/.test(first.pat), search: false, count: 0, also: 0, ex: [], found: [], hx: [],
    }
  })
}

const weight = (piece: string) => [...piece].reduce((n, ch) => n + (isKanji(ch) ? 2 : 1), 0)

/** The best place among several: the one that covers most, and of those the first. */
const best = (found: Hit[]) => found.reduce<Hit | undefined>((a, h) => !a || h.size > a.size || (h.size === a.size && h.spans[0][0] < a.spans[0][0]) ? h : a, undefined)

/** Whether a place is one where the pattern is used as in its lessons: its words the same parts of speech, after
 * the same kind of word, and not made a noun or inflected on where the lessons' never are (かたわら is not the
 * pattern in かたわらに立つ, nor とはいえ in とはいえない). A word that joins two sentences ("A。ただ B") begins one
 * and has a comma after it: ただ、… and not ただ待つ. */
const fits = (p: Pattern, h: Hit) => (!p.sigs.size || p.sigs.has(h.sig)) && (!p.open || !p.prevs.size || p.prevs.has(h.prev))
  && h.next.every((n, k) => !n || p.nexts.has(`${k} ${n}`))
  && (!p.joins || (h.prev === '^' && h.comma))

/** Learns each pattern from its lessons' examples, and says which to look for in real sentences: those found in
 * three of four of their own examples, with a piece long enough not to be found by chance. A piece of two kana is
 * enough only if it is one word (つつ, まい) and the whole of the pattern. */
export function learn(all: Pattern[], tokenise: Tokenise, fixes: GrammarOverrides = {}): void {
  for (const p of all) {
    const examples = [p.point, ...p.others.map(o => o.point)].flatMap(pt => pt.examples)
    p.of = examples.length
    let oneWord = true
    for (const ex of examples) {
      const h = best(hits(toks(tokenise(ex.jp)), p.alts))
      if (!h) continue
      p.own++
      p.sigs.add(h.sig); p.prevs.add(h.prev); p.atts.set(h.att, (p.atts.get(h.att) ?? 0) + 1); h.next.forEach((n, k) => n && p.nexts.add(`${k} ${n}`))
      if (h.sig.includes('+') || h.sig.includes('…')) oneWord = false
    }
    // a piece said twice (とか…とか) is as good as a longer one
    const strong = Math.min(...p.alts.map(a => Math.max(...a.map((piece, j) => weight(piece) + (a.indexOf(piece) !== j ? 1 : 0)))), 99)
    p.why = !p.alts.length ? 'nothing to look for in the title'
      : p.own < Math.ceil(0.6 * p.of) ? `found in ${p.own} of its ${p.of} examples`
      : strong < 2 || (strong === 2 && !(oneWord && p.alts.every(a => a.length === 1))) ? 'too short to tell from other uses'
      : undefined
    const fix = fixes[p.id]
    if (fix?.sigs) p.sigs = new Set(fix.sigs)
    if (fix?.prevs) p.prevs = new Set(fix.prevs)
    p.search = fix?.search ?? !p.why
    if (p.search) p.why = undefined
    else p.why ??= 'left out by hand'
  }
}

/** Looks through a sentence for the patterns: which are in it and where. A pattern found inside a longer one
 * (こと in ことができる, ている in ているところ) is not counted: the sentence is an example of the longer. */
export function finder(all: Pattern[]): (ts: Tok[]) => { p: Pattern; hit: Hit }[] {
  const byStart = new Map<string, Pattern[]>()
  for (const p of all) if (p.search) for (const ch of new Set(p.alts.map(a => a[0][0]))) { const l = byStart.get(ch); if (l) l.push(p); else byStart.set(ch, [p]) }
  return ts => {
    const maybe = new Set<Pattern>()
    for (const t of ts) for (const f of [...t.forms, ...t.base]) for (const p of byStart.get(f[0]) ?? []) maybe.add(p)
    const found: { p: Pattern; hit: Hit }[] = []
    for (const p of maybe) { const hit = best(hits(ts, p.alts).filter(h => fits(p, h))); if (hit) found.push({ p, hit }) }
    const inside = (a: Hit, b: Hit) => a.size < b.size && a.spans.every(([f, t]) => b.spans.some(([bf, bt]) => f >= bf && t <= bt))
    return found.filter(x => !found.some(y => y !== x && inside(x.hit, y.hit)))
  }
}

// --- furigana ---------------------------------------------------------------------------------------------------

const KANJI_RUN = /[一-鿿々]+|[^一-鿿々]+/g
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A sentence with furigana as Tatoeba writes it, from the tokeniser's readings: [食|た]べる. A machine's reading:
 * right for most words, and wrong for some. */
export function withFurigana(morphs: Morph[]): string {
  return morphs.map(m => {
    const s = m.surface_form.replace(/\[/g, '［').replace(/\]/g, '］').replace(/\|/g, '｜')
    if (![...s].some(ch => isKanji(ch) || ch === '々') || !m.reading || m.reading === '*') return s
    const read = toHiragana(m.reading), parts = s.match(KANJI_RUN)!
    const found = new RegExp('^' + parts.map(p => isKanji(p[0]) || p[0] === '々' ? '(.+)' : literal(toHiragana(p))).join('') + '$').exec(read)
    if (!found) return `[${s}|${read}]`
    let g = 1
    return parts.map(p => isKanji(p[0]) || p[0] === '々' ? `[${p}|${found[g++]}]` : p).join('')
  }).join('')
}

/** A sentence with a place marked in it. */
export const marked = (ja: string, en: string, src: number | string, hit?: Hit): Sentence =>
  hit ? [ja, en, src, ...hit.spans.flat()] as Sentence : [ja, en, src]

// --- real sentences ---------------------------------------------------------------------------------------------

/** A sentence to look in: Tatoeba's, with the dictionary words in it where its index has them. */
export type Real = { id: number; ja: string; furi?: string; reviewed: boolean; en: string; indexed: boolean; tokens: { seq?: string }[] }

const KEEP = 5
/** Sentences in the Japanese of another age (Tatoeba has verses of an old Bible), where たる and なり are other words. */
const OLD = /[ゐゑ]|給[ふひへは]|[來眞從僞惡國學體]/

/** Written prose to look in where Tatoeba has too few sentences of a pattern. level: the level of a word on the
 * word lists, by how it is written. */
export type More = { sents: Prose[]; level: (form: string) => number | undefined }

/** The words a reader must know to follow a sentence: what a dictionary has an entry for. */
const CONTENT = new Set(['名詞 一般', '名詞 サ変接続', '名詞 形容動詞語幹', '名詞 副詞可能', '動詞 自立', '形容詞 自立', '副詞 一般'])
/** A sentence of prose worse than this is not shown: three names in it, or as many words from beyond the lists. */
const FLOOR = -6

/** Finds the patterns in real sentences, and keeps the best few for each: with furigana checked by a person, short
 * but not a fragment, and with no word harder than the pattern's own level (`wordLevel`: the level of a dictionary
 * entry that is on the word lists). A pattern Tatoeba has too few of is then looked for in written prose (`more`),
 * which has the formal patterns everyday sentences lack: whole sentences only, the plainest first (few names and
 * numbers, words from the lists), one an article, and after Tatoeba's. Then gives each pattern its lessons' own
 * examples, the pattern marked where it is found. */
export function search(all: Pattern[], sents: Real[], tokenise: Tokenise, wordLevel: Map<string, number>, fixes: GrammarOverrides = {}, more?: More): void {
  const find = finder(all)
  type Cand = { ja: string; en: string; src: number | string; furi?: string; hit: Hit; score: number }
  const cands = new Map<Pattern, Cand[]>()
  const add = (to: Map<Pattern, Cand[]>, p: Pattern, c: Cand) => { const list = to.get(p); if (list) list.push(c); else to.set(p, [c]) }
  for (const s of sents) {
    const n = [...s.ja].length
    if (n < 5 || n > 60 || s.en.length > 160 || OLD.test(s.ja)) continue
    for (const { p, hit } of find(toks(tokenise(s.ja)))) {
      const fix = fixes[p.id]
      if (fix?.deny?.includes(s.id)) continue
      if (fix?.reads && (!s.furi || readingOf(s.furi, hit.spans[0][0], hit.spans[0][1]) !== fix.reads)) continue
      p.count++
      p.atts.set(hit.att, (p.atts.get(hit.att) ?? 0) + 1)
      let harder = 0
      for (const o of s.tokens) { const l = wordLevel.get(o.seq ?? ''); if (l !== undefined && l < p.level) harder += p.level - l }
      const score = (s.reviewed ? 2 : 0) - (s.furi ? 0 : 3) + (s.indexed ? 1 : 0) - (n < 8 ? (8 - n) * 0.7 : n > 28 ? (n - 28) * 0.25 : 0) - 1.5 * harder
      add(cands, p, { ja: s.ja, en: s.en, src: s.id, furi: s.furi, hit, score })
    }
  }
  const alike = (a: Cand, b: Cand) => a.en === b.en || a.ja === b.ja || a.ja.slice(0, 8) === b.ja.slice(0, 8)
  const kept = new Map<Pattern, Cand[]>()
  for (const p of all) {
    const list: Cand[] = []
    for (const x of (cands.get(p) ?? []).sort((a, b) => b.score - a.score || (a.src as number) - (b.src as number))) {
      if (list.some(k => alike(k, x))) continue
      list.push(x)
      if (list.length === KEEP) break
    }
    kept.set(p, list)
  }

  const short = new Set(all.filter(p => p.search && kept.get(p)!.length < KEEP && fixes[p.id]?.prose !== false))
  if (more && short.size) {
    const prose = new Map<Pattern, Cand[]>()
    for (const s of more.sents) {
      if (OLD.test(s.ja)) continue
      const morphs = tokenise(s.ja), last = morphs.at(-2)
      // a whole sentence: not one that goes on from the last (が、…), nor a heading or a note that ends in a noun
      if (!last || /^(?:助詞|助動詞|記号)$/.test(morphs[0].pos) || !/^(?:動詞|形容詞|助動詞)$/.test(last.pos)) continue
      const found = find(toks(morphs)).filter(x => short.has(x.p))
      if (!found.length) continue
      const n = [...s.ja].length, furi = withFurigana(morphs)
      // a long run of kanji is a name, a title or a quotation from Chinese
      let plain = -(n > 28 ? (n - 28) * 0.25 : 0) - (/[一-鿿]{7,}/.test(s.ja) ? 2 : 0)
      for (const m of morphs) plain -= m.pos_detail_1 === '固有名詞' ? 2 : m.pos_detail_1 === '数' ? 0.5 : 0
      for (const { p, hit } of found) {
        const fix = fixes[p.id]
        if (fix?.deny?.includes(s.ja)) continue
        if (fix?.reads && readingOf(furi, hit.spans[0][0], hit.spans[0][1]) !== fix.reads) continue
        p.also++
        p.atts.set(hit.att, (p.atts.get(hit.att) ?? 0) + 1)
        let score = plain
        for (const m of morphs) {
          if (!CONTENT.has(`${m.pos} ${m.pos_detail_1}`)) continue
          const l = more.level(m.basic_form === '*' ? m.surface_form : m.basic_form)
          if (l === undefined) score -= [...m.surface_form].some(isKanji) ? 0.6 : 0
          else if (l < p.level) score -= 1.5 * (p.level - l)
        }
        if (score >= FLOOR) add(prose, p, { ja: s.ja, en: s.en, src: `kyoto:${s.title}`, furi, hit, score })
      }
    }
    for (const p of short) {
      const list = kept.get(p)!
      for (const x of (prose.get(p) ?? []).sort((a, b) => b.score - a.score || (a.ja < b.ja ? -1 : 1))) {
        if (list.length === KEEP) break
        if (!list.some(k => alike(k, x) || k.src === x.src)) list.push(x)
      }
    }
  }

  for (const p of all) {
    const list = kept.get(p)!
    p.ex = list.map(x => marked(x.furi ?? withFurigana(tokenise(x.ja)), x.en, x.src, x.hit))
    p.found = list.map(x => x.hit)
    p.hx = p.point.examples.map(ex => {
      const morphs = tokenise(ex.jp)
      return marked(withFurigana(morphs), ex.en, 'hanabira', best(hits(toks(morphs), p.alts)))
    })
  }
}

// --- what else could fill the blank -----------------------------------------------------------------------------

/** Whether a pattern used this way ends as a verb or adjective does: it closes a clause (ざるを得ない), where others
 * join one to the next (ものの) or follow a noun (にとって). */
const closes = (sig: string) => /^(?:動詞|形容詞|助動詞)/.test(sig.split(' … ').at(-1)!.split('+').at(-1)!)

const OFFERED = 10

/** For each pattern and each real sentence kept for it: the other patterns to offer in its place when the pattern
 * is blanked out of the sentence, as places in `all`, the likeliest to be taken for it first.
 *
 * A wrong choice is worth offering if nothing but its meaning rules it out. So it has as many pieces as the
 * blank has gaps, has been seen after the same form of word as stands before the blank (行か takes ざるを得ない and
 * ずにはいられない, not ことができる; seen more than once in twenty times, as the tokeniser errs), and ends a clause
 * or does not, as the pattern does here. Where too few are
 * like that, those that follow the same kind of word, then any with as many pieces, then any. A pattern written
 * inside the other (ように in ようになる) is never offered: it may be as right. Whether one means the same is left to the app, which has the
 * meanings. Of those that could be offered, the nearest in difficulty. */
export function confusable(all: Pattern[]): number[][][] {
  const text = all.map(p => p.alts.map(a => a.join('')))
  const of = all.map((p, row) => {
    const seen = [...p.atts.values()].reduce((a, n) => a + n, 0)
    return { row, p, label: bare(p.pat), pieces: p.alts[0]?.length ?? 0, closes: [...p.sigs].some(closes), follows: (att: string) => (p.atts.get(att) ?? 0) > seen / 20 }
  })
  return all.map((p, row) => p.found.map(h => {
    const end = closes(h.sig), me = of[row]
    const kin = (d: number) => text[d].some(x => text[row].some(y => x.includes(y) || y.includes(x)))
    const could = of.filter(d => d.row !== row && d.label && d.label !== me.label && d.p.atts.size > 0 && !kin(d.row))
      .sort((a, b) => Math.abs(a.row - row) - Math.abs(b.row - row))
    const alike = (d: typeof me) => d.pieces === h.spans.length && d.p.joins === p.joins && d.p.open === p.open
    const tiers: ((d: typeof me) => boolean)[] = [
      d => alike(d) && d.closes === end && (!p.open || d.follows(h.att)),
      d => alike(d) && d.closes === end && (!p.open || d.p.prevs.has(h.prev)),
      alike,
      d => d.pieces === h.spans.length,
      () => true,
    ]
    const out: number[] = []
    for (const tier of tiers) {
      for (const d of could) if (out.length < OFFERED && !out.includes(d.row) && tier(d)) out.push(d.row)
      if (out.length >= OFFERED) break
    }
    return out
  }))
}
