import { describe, expect, it } from 'vitest'
import { frequencies, tokens } from './freq.ts'
import type { JSense, JWord } from './jmdict.ts'
import { csv } from './fetch.ts'
import { unpack, wordfreq } from './msgpack.ts'
import { buildWords, posClass, shortGloss, type Row } from './words.ts'

const sense = (glosses: string[], pos = ['n'], misc: string[] = []): JSense => ({
  partOfSpeech: pos, appliesToKanji: ['*'], appliesToKana: ['*'], field: [], dialect: [], misc, info: [],
  gloss: glosses.map(text => ({ lang: 'eng', type: null, text })),
})
const word = (id: string, kanji: (string | [string, string])[], kana: string[], senses: JSense[]): JWord => ({
  id,
  kanji: kanji.map(k => typeof k === 'string' ? { text: k, common: true, tags: [] } : { text: k[0], common: false, tags: [k[1]] }),
  kana: kana.map(text => ({ text, common: true, tags: [], appliesToKanji: ['*'] })),
  sense: senses,
})
const row = (seq: string, kana: string, kanji: string, level: number): Row => ({ seq, kana, kanji, def: '', level })
const freq = (counts: Record<string, number>) => frequencies(new Map(Object.entries(counts)))

describe('frequencies', () => {
  it('counts a verb by its stems', () => {
    expect(tokens('食べる', ['v1'])).toEqual(['食べる', '食べ'])
    expect(tokens('書く', ['v5k'])).toContain('書い')
    expect(freq({ 食べる: 1, 食べ: 3 }).of('食べる', ['v1'])).toBe(4)
  })
  it('does not count a word in kana by its stems, which are other words', () => {
    const f = freq({ どく: 1, どこ: 1000 })
    expect(f.of('どく', ['v5k'])).toBeLessThan(10)
  })
  it('estimates a word not in the list from its pieces, as rarer than any of them', () => {
    const f = freq({ 誕生: 4e-5, 日: 1e-3, かも: 1e-4, かもし: 1e-7, しれ: 2e-5, れ: 1e-3, ない: 5e-3 })
    expect(f.counted('誕生日')).toBe(0)
    expect(f.of('誕生日')).toBeGreaterThan(0)
    expect(f.of('誕生日')).toBeLessThan(4e-5)
    // cut as かも・しれ・ない, not at the longest piece first (かもし・れ・ない)
    expect(f.of('かもしれない')).toBeGreaterThan(1e-7)
    expect(f.of('ぴょ')).toBe(0)
  })
  it('gives each kanji its share', () => {
    const f = freq({ 日本: 3, 本: 1 })
    expect(f.kanji.get('本')).toBeCloseTo(4 / 7)
  })
})

describe('reading the sources', () => {
  it('reads CSV with quoted commas', () => {
    expect(csv('a,b\n1,"x, ""y"""\n')).toEqual([{ a: '1', b: 'x, "y"' }])
  })
  it('reads msgpack, and wordfreq\'s lists', () => {
    // [ {format: 'cB', version: 1}, ['a'], [], ['b', 'c'] ]: a is met 1 time in 1, b and c 1 in 10^(2/100)
    const bytes = Uint8Array.from([0x94, 0x82, 0xa6, ...Buffer.from('format'), 0xa2, ...Buffer.from('cB'), 0xa7, ...Buffer.from('version'), 1,
      0x91, 0xa1, 0x61, 0x90, 0x92, 0xa1, 0x62, 0xa1, 0x63])
    expect(unpack(bytes)).toEqual([{ format: 'cB', version: 1 }, ['a'], [], ['b', 'c']])
    const f = wordfreq(bytes)
    expect(f.get('a')).toBe(1)
    expect(f.get('c')).toBeCloseTo(10 ** -0.02)
  })
})

describe('word cards', () => {
  it('names the part of speech', () => {
    expect(posClass(['v5k', 'vt'])).toBe('v')
    expect(posClass(['n', 'vs', 'vt'])).toBe('n')    // 説明: a noun, used with する
    expect(posClass(['adj-i'])).toBe('i')
    expect(posClass(['adj-na'])).toBe('a')
    expect(posClass(['adv'])).toBe('d')
    expect(posClass(['prt'])).toBe('x')
  })
  it('shortens glosses', () => {
    expect(shortGloss([sense(['to eat', 'to live on (e.g. a salary)', 'to subsist on'])])).toBe('to eat; to live on; to subsist on')
    expect(shortGloss([sense(['wind']), sense(['manner'])])).toBe('wind; manner')
  })

  const dict = [
    word('1', ['会う', '逢う', '遭う'], ['あう'], [sense(['to meet'], ['v5u'])]),
    word('2', ['貴方'], ['あなた'], [sense(['you'], ['pn'], ['uk'])]),
    word('3', ['既に'], ['すでに'], [sense(['already'], ['adv'], ['uk'])]),
    word('4', ['朝ご飯', '朝ごはん', ['朝御飯', 'rK']], ['あさごはん'], [sense(['breakfast'])]),
    word('5', ['成る'], ['なる'], [sense(['to become'], ['v5r'], ['uk'])]),
    word('6', ['生る'], ['なる'], [sense(['to bear fruit'], ['v5r'], ['uk'])]),
    word('7', ['勤める'], ['つとめる'], [sense(['to work for'], ['v1'])]),
    word('8', ['務める'], ['つとめる'], [sense(['to serve as'], ['v1'])]),
    word('9', ['秭'], ['し'], [sense(['septillion'])]),
  ]
  const f = freq({
    会う: 5e-5, 会い: 5e-5, 遭う: 1e-6, あなた: 4e-4, 貴方: 2e-5, すでに: 7e-5, 既に: 6e-5, 朝: 1e-4, ご飯: 5e-5,
    なる: 6e-3, 成る: 1e-5, 生る: 1e-7, 勤める: 1e-5, 務める: 2e-5,
  })
  const rows = [
    row('1', 'あう', '会う', 5), row('1', 'あう', '遭う', 2), row('1', 'あう', '', 4),
    row('2', 'あなた', '貴方', 5), row('3', 'すでに', '既に', 3), row('4', 'あさごはん', '朝御飯', 5),
    row('5', 'なる', '成る', 5), row('6', 'なる', '生る', 2), row('7', 'つとめる', '務める', 2),
    row('9', 'し', '秭', 1), row('', 'い', '依', 1), row('404', 'ない', '', 1),
  ]
  const { cards, notes } = buildWords(rows, dict, f)
  const card = (id: string) => cards.find(c => c.id === id)!

  it('makes a card for each way a word is written, and one for rows that differ only in kana', () => {
    expect(card('1:会')).toMatchObject({ form: '会う', readings: ['あう'], level: 5, pos: 'v' })
    expect(card('1:遭')).toMatchObject({ form: '遭う', level: 2 })
    expect(notes.merged).toBe(1)
  })
  it('asks in kana what is written in kana, unless it is written in kanji often', () => {
    expect(card('2')).toMatchObject({ form: 'あなた', readings: [], other: ['貴方'], uk: true })
    expect(card('3')).toMatchObject({ form: '既に', readings: ['すでに'], uk: true })
    expect(buildWords(rows, dict, f, { kana: ['既に'] }).cards.find(c => c.id === '3')).toMatchObject({ form: 'すでに', readings: [] })
    expect(buildWords(rows, dict, f, { kanji: ['貴方'] }).cards.find(c => c.id === '2')).toMatchObject({ form: '貴方', readings: ['あなた'] })
  })
  it('asks a rare spelling as the word is usually written', () => {
    expect(card('4:朝飯')).toMatchObject({ form: '朝ご飯', readings: ['あさごはん'] })
  })
  it('shares a count between words written the same, most to the easier', () => {
    expect(card('5').form).toBe('なる')
    expect(card('6').form).toBe('なる')
    expect(card('5').freq).toBeGreaterThan(50 * card('6').freq)
    expect(card('5').freq + card('6').freq).toBeLessThan(6e-3 * 4.5 * 1.01)
  })
  it('shares it as the example sentences have the words, in that spelling, and gives the common one the easier level', () => {
    // the lists have "to bear fruit" at N5 and "to become" at N2: the wrong way round
    const turned = rows.map(r => r.seq === '5' ? { ...r, level: 2 } : r.seq === '6' ? { ...r, level: 5 } : r)
    const counted = buildWords(turned, dict, f, {}, new Map([['5', 1533], ['5\t', 1500], ['6', 9], ['6\t', 9]]))
    const of = (id: string) => counted.cards.find(c => c.id === id)!
    expect(of('5').level).toBe(5)
    expect(of('6').level).toBe(2)
    expect(counted.notes.swapped).toHaveLength(1)
    expect(of('5').freq).toBeGreaterThan(100 * of('6').freq)
    // too few sentences to tell: as the lists have it
    const unsure = buildWords(turned, dict, f, {}, new Map([['5', 4], ['5\t', 4], ['6', 1], ['6\t', 1]]))
    expect(unsure.cards.find(c => c.id === '5')!.level).toBe(2)
    expect(unsure.notes.swapped).toHaveLength(0)
  })
  it('moves a row to the entry that has its spelling now', () => {
    expect(card('8:務')).toMatchObject({ form: '務める' })
    expect(notes.moved).toHaveLength(1)
  })
  it('leaves out what is no word to learn, and says so', () => {
    expect(cards.some(c => c.seq === '9')).toBe(false)
    expect(notes.dropped).toHaveLength(1)
    expect(notes.noSeq).toHaveLength(1)
    expect(notes.noEntry).toHaveLength(1)
    expect(buildWords(rows, dict, f, { drop: ['2'] }).cards.some(c => c.id === '2')).toBe(false)
  })
  it('gives every card an id of its own', () => {
    expect(new Set(cards.map(c => c.id)).size).toBe(cards.length)
  })
})
