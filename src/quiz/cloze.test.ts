import { describe, expect, it } from 'vitest'
import { GRAMMAR } from '../core/queue.ts'
import { makeData } from '../data/deck.ts'
import type { GrammarDetail, Index, Sentence } from '../data/types.ts'
import { bare, cloze, sentenceKey } from './cloze.ts'

describe('a pattern as offered for a blank', () => {
  it('is without the words that stand for the rest of the sentence', () => {
    expect(bare('Verb ている')).toBe('ている')
    expect(bare('～ざるを得ない')).toBe('ざるを得ない')
    expect(bare('Noun をよそに')).toBe('をよそに')
    expect(bare('あまり～ない')).toBe('あまり～ない')
    expect(bare('A。すると B')).toBe('すると')
    expect(bare('A。しかし、～B')).toBe('しかし')
    expect(bare('～たり、～たりします')).toBe('たり～たりします')
    expect(bare('Noun ぬいた Noun')).toBe('ぬいた')
    expect(bare('い-Adjective くする / なる')).toBe('くする / なる')
    expect(bare('Verb る / Noun(である) 限り(は)')).toBe('限り')
    expect(bare('Noun1 が Noun1 なら、 Noun2 も Noun2 だ')).toBe('が～なら～も～だ')
    expect(bare('Verb ませんか。')).toBe('ませんか')
    expect(bare('い-Adjective: Negative Polite Form')).toBe('')
  })
})

const pats: [pat: string, gloss: string][] = [
  ['～ざるを得ない', 'cannot help but; no choice but to'], ['～ずにはいられない', 'cannot help but do'], ['Verb べきだ', 'should; ought to'],
  ['～かねない', 'might; could possibly'], ['～ことになる', 'it has been decided that'], ['Verb ようがない', 'there is no way to'],
  ['～わけがない', 'there is no reason that'], ['Noun にとって', 'for; from the standpoint of'], ['～ものだ', 'used to; it is natural that'],
]
const index: Index = {
  v: 1, built: '', src: {},
  k: { ch: '', l: '', u: [], on: [], kun: [], g: [], sc: [] },
  w: { id: [], f: [], r: [], g: [], l: '', p: '', u: [] },
  g: { id: pats.map(p => `2:${p[0]}`), pat: pats.map(p => p[0]), g: pats.map(p => p[1]), l: '2'.repeat(pats.length), u: pats.map(() => 300), cz: '1' + '0'.repeat(pats.length - 1) },
}
const d = makeData(index)
const ex = (id: number, ja: string, from: number, to: number): Sentence => [ja, `sentence ${id}`, id, from, to]
const more: GrammarDetail = {
  short: '',
  ex: [ex(11, '[行|い]かざるを[得|え]なかった。', 2, 8), ex(12, '[認|みと]めざるを[得|え]ない。', 2, 8), ex(13, '[笑|わら]わざるを[得|え]なかった。', 2, 8)],
  cf: [[1, 2, 3, 4, 5, 6, 8, 7], [2, 3, 4, 5], [1]],
}

describe('a pattern asked by filling it in', () => {
  it('is among three others, none of which means the same', () => {
    for (let seed = 1; seed < 30; seed++) {
      const q = cloze(d, d.from[GRAMMAR], more, 0, seed)!
      expect(q.ex[2]).toBe(11)
      expect(q.choices.options).toHaveLength(4)
      expect(new Set(q.choices.options).size).toBe(4)
      expect(q.choices.options[q.choices.answer]).toBe('ざるを得ない')
      expect(q.choices.options).not.toContain('ずにはいられない')          // "cannot help but", as the pattern itself
      expect(q.choices.options).not.toContain('にとって')                   // offered last, and others come before it
    }
  })
  it('varies the three among the likeliest', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed < 40; seed++) for (const o of cloze(d, d.from[GRAMMAR], more, 0, seed)!.choices.options) seen.add(o)
    expect(seen.size).toBeGreaterThan(4)
  })
  it('takes a sentence in turn, and leaves out those the learner flagged', () => {
    expect([0, 1, 2, 3].map(turn => cloze(d, d.from[GRAMMAR], more, turn, 5)!.ex[2])).toEqual([11, 12, 13, 11])
    expect([0, 1, 2].map(turn => cloze(d, d.from[GRAMMAR], more, turn, 5, [12])!.ex[2])).toEqual([11, 13, 11])
    expect(cloze(d, d.from[GRAMMAR], more, 0, 5, [11, 12, 13])).toBeUndefined()
    expect(sentenceKey(more.ex![0])).toBe(11)
    expect(sentenceKey(['[雨|あめ]だ。', '', 'hanabira'])).toBe('雨だ。')
  })
  it('fills up from the patterns near it where too few are offered', () => {
    const q = cloze(d, d.from[GRAMMAR], more, 2, 7)!
    expect(q.choices.options).toHaveLength(4)
    expect(q.choices.options[q.choices.answer]).toBe('ざるを得ない')
    expect(q.choices.options).not.toContain('ずにはいられない')
  })
})
