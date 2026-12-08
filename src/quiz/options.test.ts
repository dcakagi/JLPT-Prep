import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GRAMMAR, KANJI, WORD } from '../core/queue.ts'
import { makeData, shown } from '../data/deck.ts'
import type { Index } from '../data/types.ts'
import { kanjiReadings, meaningChoices, nearMisses, readingChoices, said } from './options.ts'

const d = makeData(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../data/built/index.json'), 'utf8')) as Index)
const word = (form: string) => d.from[WORD] + d.index.w.f.indexOf(form)
const kanji = (ch: string) => d.kanji.indexOf(ch)

describe('near misses of a reading', () => {
  it('are a slip away', () => {
    expect(nearMisses('がっこう')).toEqual(expect.arrayContaining(['がっこ', 'かっこう', 'がこう', 'がつこう']))
    expect(nearMisses('しゅじん')).toEqual(expect.arrayContaining(['しゅうじん', 'しょじん', 'しゅしん']))
    expect(nearMisses('せいかつ')).toEqual(expect.arrayContaining(['せかつ', 'せいがつ', 'ぜいかつ']))
    expect(nearMisses('き')).toEqual(['ぎ'])
  })
  it('never include the reading itself', () => {
    for (const r of ['こうこう', 'ちち', 'つづく', 'がくせい']) expect(nearMisses(r)).not.toContain(r)
  })
})

describe('choices', () => {
  it('have the answer once, among four, in the same place for the same seed', () => {
    const i = word('説明'), a = meaningChoices(d, i, 7)
    expect(a.options).toHaveLength(4)
    expect(a.options[a.answer]).toBe(shown(d, i).gloss)
    expect(new Set(a.options).size).toBe(4)
    expect(meaningChoices(d, i, 7)).toEqual(a)
    const places = new Set(Array.from({ length: 40 }, (_, s) => meaningChoices(d, i, s).answer))
    expect(places.size).toBe(4)
  })

  it('never offer as wrong what is also right', () => {
    // every word and kanji: one answer, and no wrong choice that shares a telling word or a reading with it
    for (let i = 0; i < d.deck.n; i += 7) {
      const me = shown(d, i), m = meaningChoices(d, i, i)
      expect(m.options.length, me.form).toBe(4)
      const mine = new Set(said(me.gloss))
      m.options.forEach((o, j) => { if (j !== m.answer) expect(said(o).some(w => mine.has(w)), `${me.form}: ${o}`).toBe(false) })
      if (!d.deck.two[i] || me.kind === GRAMMAR) continue     // a pattern's second question is a blank to fill (cloze.ts)
      const r = readingChoices(d, i, i)
      expect(r.options.length, me.form).toBe(4)
      expect(new Set(r.options).size, me.form).toBe(4)
      if (me.kind === WORD) r.options.forEach((o, j) => expect(me.readings.includes(o), `${me.form}: ${o}`).toBe(j === r.answer))
    }
  })

  it('offer readings a slip away from a word\'s own', () => {
    const r = readingChoices(d, word('学校'), 3)
    expect(r.options[r.answer]).toBe('がっこう')
    const slips = nearMisses('がっこう')
    r.options.forEach((o, j) => { if (j !== r.answer) expect(slips).toContain(o) })
  })

  it('ask a kanji for its main readings', () => {
    expect(kanjiReadings(d, kanji('会'))).toBe('カイ　あ(う)')
    const r = readingChoices(d, kanji('会'), 5)
    expect(r.options[r.answer]).toBe('カイ　あ(う)')
    expect(shown(d, kanji('会')).kind).toBe(KANJI)
  })
})
