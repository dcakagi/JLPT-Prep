// Word cards, from the JLPT word lists and JMdict.
import { hasKanji, isKanji, REPEAT } from '../../src/core/ja.ts'
import type { Freq } from './freq.ts'
import { appliesTo, odd, type JSense, type JWord } from './jmdict.ts'

export type Row = { seq: string; kana: string; kanji: string; def: string; level: number }

export type WordCard = {
  id: string            // without the kind: "1198180:会"
  seq: string
  form: string          // what is asked
  readings: string[]    // accepted, the main one first; none when the form is kana
  kana: string[]        // every reading of the word, for a card asked in kana
  other: string[]       // other ways it is written
  gloss: string         // short
  senses: JSense[]
  pos: string           // one letter
  tags: string[]        // JMdict's part-of-speech tags of the first sense
  level: number
  freq: number
  uk: boolean           // usually written in kana
}

/** Hand corrections. kana: spellings in kanji not to ask, though the counts say they are common (the counts are of
 * another word written the same). kanji: spellings to ask though the word is usually written in kana.
 * drop: cards to leave out, by id. */
export type WordOverrides = { kana?: string[]; kanji?: string[]; drop?: string[] }

export type WordNotes = {
  noSeq: Row[]; noEntry: Row[]; reading: string[]; merged: number
  moved: string[]       // rows whose entry no longer has their spelling, moved to the entry that has
  rare: string[]        // rows in a spelling JMdict calls rare, asked in the usual one
  inKanji: string[]     // words usually written in kana, asked in kanji as they are written often enough
  dropped: string[]     // cards left out: by hand, or never met in the frequency list at all
  capped: string[]      // cards taken as rarer than their spelling is, by their example sentences
  swapped: string[]     // pairs written the same in kana that changed levels: the common one has the easier
}

/** How often, of the times it is in kana, a word usually written in kana must be in kanji to be asked in kanji. */
const OFTEN = 0.3

/** The kanji a spelling is written with, as one string: 現われる and 現れる are 現, 人々 is 人々. */
const signature = (text: string) => [...text].filter(ch => isKanji(ch) || ch === REPEAT).join('')

/** One letter for the part of speech, from JMdict's tags: what the wrong answers of a quiz should share. */
export function posClass(tags: string[]): string {
  // vs, vt and vi say how a word is used (with する; with or without an object), not that it is a verb
  if (tags.some(t => /^v([1245]|[knrz]$|s-|-unspec)/.test(t))) return 'v'
  if (tags.includes('adj-i') || tags.includes('adj-ix')) return 'i'
  if (tags.includes('adj-na') && !tags.some(t => t === 'n' || t === 'vs')) return 'a'
  if (tags.some(t => t === 'n' || t === 'vs' || t.startsWith('n-') || t === 'pn' || t === 'num' || t === 'ctr')) return 'n'
  if (tags.includes('adj-na') || tags.some(t => t.startsWith('adj'))) return 'a'
  if (tags.some(t => t.startsWith('adv'))) return 'd'
  return 'x'
}

/** A gloss without its trailing explanation in brackets, where what is left still says something. */
const trim = (g: string) => { const cut = g.replace(/\s*\([^()]*\)\s*$/, '').trim(); return cut.length >= 3 ? cut : g }

/** A short gloss: the first glosses of the first sense, and of the second where the first says little, up to
 * about 45 characters. */
export function shortGloss(senses: JSense[]): string {
  const out: string[] = []
  let length = 0
  const take = (texts: string[], most: number) => {
    for (const t of texts.slice(0, most)) {
      const g = trim(t)
      if (out.includes(g)) continue
      if (out.length && length + g.length > 45) return
      out.push(g); length += g.length + 2
    }
  }
  take(senses[0]?.gloss.map(g => g.text) ?? [], 3)
  if (out.length < 2 && senses[1]) take(senses[1].gloss.map(g => g.text), 1)
  return out.join('; ')
}

/** A way a word is written, how often that is met, and how often the word is written in a way that is its alone:
 * what says how much of a count shared with other words is this word's. */
type Surface = { text: string; count: number; own: number }
type Draft = WordCard & { surfaces: Surface[]; extra: number }

/** How many times as common as its count of example sentences says a word may be taken to be, where the count of
 * how it is written cannot be trusted: Tatoeba's sentences are everyday speech, and a word of the written language
 * is in few of them. */
const TRUSTED = 20

/** counts: for each dictionary entry, how many example sentences have it, in all and in each spelling
 * (entryCounts in tatoeba.ts): the one count that is of the word and not only of how it is written. */
export function buildWords(rows: Row[], all: JWord[], freq: Freq, fixes: WordOverrides = {}, counts?: Map<string, number>): { cards: WordCard[]; notes: WordNotes } {
  const notes: WordNotes = { noSeq: [], noEntry: [], reading: [], merged: 0, moved: [], rare: [], inKanji: [], dropped: [], capped: [], swapped: [] }
  const dict = new Map(all.map(w => [w.id, w]))
  const written = new Map<string, JWord[]>()
  for (const w of all) for (const j of w.kanji) written.set(j.text, [...(written.get(j.text) ?? []), w])
  const keepKana = new Set(fixes.kana), askKanji = new Set(fixes.kanji)

  const bySeq = new Map<string, Row[]>()
  for (let r of rows) {
    if (!r.seq) { notes.noSeq.push(r); continue }
    const e = dict.get(r.seq)
    if (!e) { notes.noEntry.push(r); continue }
    // an entry split in two since the list was made: the row goes with its spelling
    if (r.kanji && !e.kanji.some(j => signature(j.text) === signature(r.kanji))) {
      const now = (written.get(r.kanji) ?? []).filter(w => w.kana.some(k => k.text === r.kana))
      if (now.length === 1) { notes.moved.push(`${r.kanji} ${r.kana}: ${r.seq} → ${now[0].id}`); r = { ...r, seq: now[0].id } }
    }
    bySeq.set(r.seq, [...(bySeq.get(r.seq) ?? []), r])
  }
  // which entries each spelling in the lists is of: one written like another word is not asked in place of kana
  const listed = new Map<string, Set<string>>()
  for (const [seq, group] of bySeq) for (const r of group) if (r.kanji) listed.set(r.kanji, (listed.get(r.kanji) ?? new Set()).add(seq))

  const drafts: Draft[] = []
  for (const [seq, group] of bySeq) {
    const e = dict.get(seq)!
    // easiest first: the level of a card is that of the easiest list that has it
    group.sort((a, b) => b.level - a.level)
    const uk = !!e.sense[0]?.misc.includes('uk') || !e.kanji.length
    const usual = (kana: string) => e.kanji.filter(j => !odd(j.tags) && e.kana.some(k => k.text === kana && appliesTo(k.appliesToKanji, j.text)))
    const best = (forms: typeof e.kanji) => forms.find(j => j.common) ?? forms[0]
    const shared = (a: string, b: string) => [...signature(a)].filter(ch => b.includes(ch)).length

    /** The spelling a row is asked in, as its kanji: none for kana. */
    const sigOf = (r: Row): string => {
      if (!r.kanji) return ''
      const same = e.kanji.filter(j => signature(j.text) === signature(r.kanji))
      if (!same.length || !same.every(j => odd(j.tags))) return signature(r.kanji)
      // 朝御飯, さ来年: a spelling JMdict calls rare. Asked as the word is usually written
      const to = usual(r.kana).sort((a, b) => shared(b.text, r.kanji) - shared(a.text, r.kanji) || +b.common - +a.common)[0]
      notes.rare.push(`${r.kanji} → ${to?.text ?? r.kana}`)
      return to ? signature(to.text) : ''
    }

    const groups = new Map<string, Row[]>()
    if (uk) {
      // one card, in kana, unless it is written in kanji often enough for that to be worth reading
      const tags = e.sense[0]?.partOfSpeech ?? []
      const can = group.flatMap(r => {
        const sig = sigOf(r)
        const j = sig ? best(e.kanji.filter(j => signature(j.text) === sig && !odd(j.tags))) : undefined
        if (!j || keepKana.has(j.text)) return []
        const alone = [...(listed.get(j.text) ?? [seq])].every(s => s === seq)
        const inKanji = freq.counted(j.text, tags), inKana = freq.of(r.kana, tags)
        return askKanji.has(j.text) || (alone && inKanji > 0 && inKanji >= OFTEN * inKana) ? [{ sig, f: inKanji }] : []
      }).sort((a, b) => b.f - a.f)[0]
      if (can) notes.inKanji.push(e.kanji.find(j => signature(j.text) === can.sig)!.text)
      groups.set(can?.sig ?? '', group)
    } else {
      // one card for each way of writing it that the lists give
      for (const r of group) { const sig = sigOf(r); groups.set(sig, [...(groups.get(sig) ?? []), r]) }
      // a row in kana joins the spelling it is a reading of
      const bare = groups.get('')
      if (bare && groups.size > 1) {
        const left: Row[] = []
        for (const r of bare) {
          const home = [...groups].find(([sig]) => sig && e.kana.some(k => k.text === r.kana && e.kanji.some(j => signature(j.text) === sig && appliesTo(k.appliesToKanji, j.text))))
          if (home) home[1].push(r); else left.push(r)
        }
        if (left.length) groups.set('', left); else groups.delete('')
      }
    }

    for (const [sig, members] of groups) {
      members.sort((a, b) => b.level - a.level)
      notes.merged += members.length - 1
      const first = members[0]
      let form: string, readings: string[] = []
      if (sig) {
        const same = e.kanji.filter(j => signature(j.text) === sig)
        form = (same.find(j => j.common && !odd(j.tags)) ?? same.find(j => !odd(j.tags)) ?? same[0])?.text ?? first.kanji
        const valid = e.kana.filter(k => !odd(k.tags) && appliesTo(k.appliesToKanji, form)).map(k => k.text)
        const given = members.map(r => r.kana).filter(k => valid.includes(k))
        if (!given.length) notes.reading.push(`${form} (${seq}): the lists read it ${members.map(r => r.kana).join('/')}, JMdict ${valid.join('/') || 'not at all'}`)
        readings = [...new Set([...given, ...valid])]
        if (!readings.length) readings = [first.kana]
      } else {
        const kana = e.kana.filter(k => !odd(k.tags)).map(k => k.text)
        form = kana.includes(first.kana) ? first.kana : kana[0] ?? first.kana
      }
      const senses = e.sense.filter(s => sig ? appliesTo(s.appliesToKanji, form) : appliesTo(s.appliesToKana, form) || !e.kanji.length)
      const use = senses.length ? senses : e.sense
      const tags = use[0]?.partOfSpeech ?? []
      const others = e.kanji.filter(j => j.text !== form && !odd(j.tags)).map(j => j.text)
      // A word usually written in kana is met both ways. Asked in kanji, it is counted in its kana too. Asked in
      // kana, the count of its kanji may be of another word (僕 is ぼく far more often than しもべ), so that is added
      // only up to as much again.
      const inKanji = sig ? freq.of(form, tags) : Math.max(0, ...e.kanji.slice(0, 3).map(j => freq.counted(j.text, tags)))
      const surfaces: Surface[] = [{ text: form, count: freq.of(form, tags), own: sig ? 0 : inKanji }]
      if (uk && sig) surfaces.push({ text: readings[0], count: freq.of(readings[0], tags), own: inKanji })
      drafts.push({
        id: sig && !uk ? `${seq}:${sig}` : seq, seq, form, readings: hasKanji(form) ? readings : [],
        kana: e.kana.filter(k => !odd(k.tags)).map(k => k.text), other: others.slice(0, 4),
        gloss: shortGloss(use), senses: use, pos: posClass(tags), tags, level: first.level, freq: 0, uk,
        surfaces, extra: sig ? 0 : inKanji,
      })
    }
  }

  // How often each is met. The counts are of what is written, so words written the same share one count: つける is
  // 付ける and 点ける, 一日 is いちにち and ついたち. It is split as the example sentences have them, in that
  // spelling (なる is "to become" in 1,533 and "to bear fruit" in 9; 外 is そと far more often than ほか, common as
  // ほか is written 他). Without those: by how often each is written in kanji of its own,
  // and failing that the easier word is taken as ten times as common for each level between them.
  const holders = new Map<string, { d: Draft; s: Surface }[]>()
  for (const d of drafts) for (const s of d.surfaces) holders.set(s.text, [...(holders.get(s.text) ?? []), { d, s }])
  for (const same of holders.values()) {
    const count = Math.max(...same.map(h => h.s.count))
    const weight = (h: typeof same[number]) => counts ? (counts.get(`${h.d.seq}\t${signature(h.s.text)}`) ?? 0) + 0.5 : Math.min(h.s.own, count) + count * 0.01 * 10 ** (h.d.level - 5)
    const total = same.reduce((a, h) => a + weight(h), 0)
    for (const h of same) {
      const share = same.length === 1 ? count : total ? count * weight(h) / total : 0
      h.d.freq += share + (h.s.text === h.d.form ? Math.min(h.d.extra, share) : 0)
    }
  }
  // Two words written the same in kana, of which the lists give the rarer the easier level: これ "this" is in the
  // N1 list, as 此れ, and the これ of the N5 list carries the number of これ "hey!". The level was meant for the
  // one that is met: they change levels, where the example sentences leave no doubt which that is.
  if (counts) {
    const alike = new Map<string, Draft[]>()
    for (const d of drafts) if (!d.readings.length) alike.set(d.form, [...(alike.get(d.form) ?? []), d])
    const n = (d: Draft) => counts.get(d.seq) ?? 0
    for (const group of alike.values()) {
      const common = group.reduce((a, b) => n(b) > n(a) ? b : a), easy = group.reduce((a, b) => b.level > a.level ? b : a)
      if (common.level >= easy.level || n(common) < 5 || n(common) < 3 * n(easy)) continue
      notes.swapped.push(`${common.form}: N${easy.level} is "${common.gloss}" (${n(common)} sentences), not "${easy.gloss}" (${n(easy)})`)
      ;[common.level, easy.level] = [easy.level, common.level]
    }
  }
  // A short word in hiragana, or of one kanji, may be written as something far more common is: まし "better" as the
  // ます of every polite verb, 的 "target" as the 的 of 積極的. Such a word is taken as no more common than its
  // example sentences allow: what a word with as many sentences usually counts, times TRUSTED.
  if (counts) {
    const sentences = (d: Draft) => counts.get(d.readings.length ? `${d.seq}\t${signature(d.form)}` : d.seq) ?? 0
    const sure = drafts.filter(d => [...signature(d.form)].length >= 2 && sentences(d) >= 5 && d.freq > 0 && d.surfaces.every(s => holders.get(s.text)!.length === 1))
    const perSentence = sure.map(d => d.freq / sentences(d)).sort((a, b) => a - b)[sure.length >> 1]
    if (perSentence) for (const d of drafts) {
      const n = [...d.form].length
      if (!(n === 1 && d.readings.length) && !(n <= 3 && /^[ぁ-ゖー]+$/.test(d.form))) continue
      const most = TRUSTED * perSentence * (sentences(d) + 1)
      if (d.freq > most) { notes.capped.push(`${d.form} (${d.gloss}): ${sentences(d)} sentences`); d.freq = most }
    }
  }
  const out = new Set(fixes.drop)
  const cards = drafts.map(({ surfaces: _s, extra: _e, ...card }) => card).filter(c => {
    // never met, even in pieces: a list row that is no word to learn (秭, 10 to the 24th)
    if (c.freq && !out.has(c.id)) return true
    notes.dropped.push(`${c.form} (${c.id}, N${c.level}: ${c.gloss})`)
    return false
  })
  return { cards, notes }
}
