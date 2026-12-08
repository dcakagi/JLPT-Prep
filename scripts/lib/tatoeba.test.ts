import { describe, expect, it } from 'vitest'
import type { JSense, JWord } from './jmdict.ts'
import { candidates, choose, entryOf, isAt, needles, parseIndex, pickExamples, plain, readingOf, type Sent } from './tatoeba.ts'
import type { WordCard } from './words.ts'

const sense = (misc: string[] = []): JSense => ({ partOfSpeech: ['n'], appliesToKanji: ['*'], appliesToKana: ['*'], field: [], dialect: [], misc, info: [], gloss: [{ lang: 'eng', type: null, text: 'x' }] })
const word = (id: string, kanji: string[], kana: string[], common = true, misc: string[] = []): JWord => ({
  id, kanji: kanji.map(text => ({ text, common, tags: [] })), kana: kana.map(text => ({ text, common, tags: [], appliesToKanji: ['*'] })), sense: [sense(misc)],
})

describe('the index', () => {
  it('reads a line', () => {
    expect(parseIndex('彼(かれ)[01] は 嬉しい{うれしかった} 為る(する){する}~ が(#2028930)[01]')).toEqual([
      { head: '彼', reading: 'かれ', sense: 1, form: '彼', good: false },
      { head: 'は', form: 'は', good: false },
      { head: '嬉しい', form: 'うれしかった', good: false },
      { head: '為る', reading: 'する', form: 'する', good: true },
      { head: 'が', ref: '2028930', sense: 1, form: 'が', good: false },
    ])
  })
  it('reads a stretch of a sentence from its furigana', () => {
    const furi = '[博士|はか|せ]が[吐|は]いて[今日|きょう|]は[休|やす]む。'
    expect(plain(furi)).toBe('博士が吐いて今日は休む。')
    expect(readingOf(furi, 0, 2)).toBe('はかせ')
    expect(readingOf(furi, 3, 6)).toBe('はいて')
    expect(readingOf(furi, 6, 8)).toBe('きょう')
    expect(readingOf('カレーを[食|た]べる', 0, 3)).toBe('かれー')
  })
})

describe('which entry a word is', () => {
  const dict = [
    word('1', ['博士'], ['はかせ']), word('2', ['博士'], ['はくし']),
    word('3', ['吐く'], ['はく']), word('4', ['吐く'], ['つく']),
    word('5', [], ['カレー']), word('6', [], ['カレー']),
    word('7', ['事'], ['こと'], true, ['uk']), word('8', [], ['こと']),
    word('9', ['彼'], ['かれ']), word('10', ['彼'], ['あれ'], false),
  ]
  const among = candidates(dict)
  const pick = (line: string, furi: string | undefined, listed: string[] = []) => {
    const [t] = parseIndex(line)
    t.from = 0; t.to = t.form.length
    return choose(among(t), t, furi, new Set(listed))
  }
  it('is the one read as the sentence reads it', () => {
    expect(pick('博士', '[博士|はか|せ]だ')).toBe('1')
    expect(pick('博士', '[博士|はく|し]だ')).toBe('2')
    expect(pick('吐く{吐いて}', '[吐|は]いて')).toBe('3')
    expect(pick('吐く{吐いた}', '[吐|つ]いた')).toBe('4')
  })
  it('is the one the index names by reading or by number', () => {
    expect(among(parseIndex('彼(かれ)')[0]).map(w => w.id)).toEqual(['9'])
    expect(among(parseIndex('彼(#10)')[0]).map(w => w.id)).toEqual(['10'])
  })
  it('is else the common one, then the one in the lists, and else none', () => {
    expect(pick('彼', undefined)).toBe('9')
    expect(pick('カレー', 'カレー')).toBeUndefined()
    expect(pick('カレー', 'カレー', ['6'])).toBe('6')
  })
  it('is the one a person has marked the sentence as read, over a reading the index gives', () => {
    const [t] = parseIndex('吐く(つく){吐いて}')
    t.from = 0; t.to = 3
    expect(entryOf(among, t, { text: '[吐|は]いて', reviewed: true }, new Set())).toBe('3')
    expect(entryOf(among, t, { text: '[吐|は]いて', reviewed: false }, new Set())).toBe('4')
    expect(entryOf(among, t, { text: '[吐|つ]いて', reviewed: true }, new Set())).toBe('4')
  })
  it('is a word in kana first, when named in kana', () => {
    expect(among(parseIndex('こと')[0]).map(w => w.id)).toEqual(['8'])
    expect(among(parseIndex('事(こと){こと}')[0]).map(w => w.id)).toEqual(['7'])
    expect(among(parseIndex('かれ')[0]).map(w => w.id)).toEqual(['9'])
  })
})

describe('a word the index has no sentence for', () => {
  const card = (form: string, readings: string[], tags = ['n']): WordCard =>
    ({ id: form, seq: form, form, readings, kana: [], other: [], gloss: '', senses: [], pos: 'n', tags, level: 1, freq: 1, uk: false })
  const has = (c: WordCard, furi: string, reviewed = true) => {
    const s = { ja: plain(furi), furi, reviewed }
    return needles(c).some(n => [...s.ja].some((_, i) => s.ja.startsWith(n, i) && isAt(c, n, s, i)))
  }
  it('is found by its spelling where it is read as the card is', () => {
    expect(has(card('芸能', ['げいのう']), '[芸能|げい|のう][界|かい]に[入|はい]る。')).toBe(true)
    expect(has(card('経緯', ['けいい']), '[事|こと]の[経緯|いきさつ]を[話|はな]す。')).toBe(false)
    expect(has(card('盛る', ['もる'], ['v5r']), 'ご[飯|はん]を[盛|も]った。')).toBe(true)
    expect(has(card('盛る', ['さかる'], ['v5r']), 'ご[飯|はん]を[盛|も]った。')).toBe(false)
  })
  it('is not found where what follows a stem is not an ending', () => {
    expect(has(card('盛る', ['もる'], ['v5r']), 'みんなで[盛|も]り[上|あ]がろう。')).toBe(false)
    expect(has(card('盛る', ['もる'], ['v5r']), 'ご[飯|はん]を[盛|も]ります。')).toBe(true)
    expect(has(card('盛る', ['もる'], ['v5r']), 'ご[飯|はん]を[盛|も]らない。')).toBe(true)
    expect(has(card('果てる', ['はてる'], ['v1']), '[力|ちから]が[果|は]てた。')).toBe(true)
    expect(has(card('愛する', ['あいする'], ['vs-s']), '[人|ひと]を[愛|あい]した。')).toBe(true)
  })
  it('is not found inside another word, if one kanji or katakana', () => {
    expect(has(card('田', ['た']), '[田|た]を[耕|たがや]す。')).toBe(true)
    expect(has(card('田', ['た']), '[田|た]を[耕|たがや]す。', false)).toBe(false)
    expect(has(card('田', ['た']), '[田中|た|なか]さんに[会|あ]う。')).toBe(false)
    expect(has(card('田', ['た']), '[田|た]んぼを[見|み]る。')).toBe(false)
    expect(has(card('盛る', ['もる'], ['v5r']), '[山盛|やま|も]りにする。')).toBe(false)
    expect(has(card('バン', []), 'バンに[乗|の]る。')).toBe(true)
    expect(has(card('バン', []), 'バンドを[組|く]む。')).toBe(false)
  })
  it('is not looked for if short and in hiragana, or inflected in kana', () => {
    expect(needles(card('かな', []))).toEqual([])
    expect(needles(card('とろける', [], ['v1']))).toEqual([])
    expect(needles(card('こんばんは', [], ['int']))).toEqual(['こんばんは'])
  })
})

describe('examples', () => {
  const card = (id: string, form: string, level: number, readings: string[] = ['x']): WordCard =>
    ({ id, seq: id.split(':')[0], form, readings, kana: [], other: [], gloss: '', senses: [], pos: 'n', tags: [], level, freq: 1, uk: false })
  const sent = (id: number, ja: string, tokens: [seq: string, form: string, good?: boolean][], reviewed = false): Sent => {
    let at = 0
    return { id, ja, en: `en ${id}`, reviewed, indexed: true, tokens: tokens.map(([seq, form, good]) => { const from = ja.indexOf(form, at); at = from + form.length; return { head: form, form, good: !!good, seq, from, to: at } }) }
  }
  const cards = [card('1:会', '会う', 5), card('1:遭', '遭う', 2), card('2', '事故', 3), card('3', 'あなた', 5, []), card('4', '審査', 1)]
  const sents = [
    sent(10, '友達に会う。', [['1', '会う']]),
    sent(11, '昨日、駅で友達に会うことができた。', [['1', '会う', true]], true),
    sent(12, '事故に遭う。', [['2', '事故'], ['1', '遭う']]),
    sent(13, 'あなたは事故の審査をする人に会う。', [['3', 'あなた'], ['2', '事故'], ['4', '審査'], ['1', '会う']]),
    sent(14, '会う。', [['1', '会う']]),
  ]
  const { examples, notes } = pickExamples(cards, sents, new Map([['2', new Set([12])]]))

  it('gives a sentence to the card written as the word is in it', () => {
    expect(examples.get('1:遭')!.map(e => e[2])).toEqual([12])
    expect(examples.get('1:会')!.map(e => e[2])).not.toContain(12)
  })
  it('puts first the checked example, with furigana a person has seen', () => {
    expect(examples.get('1:会')![0][2]).toBe(11)
  })
  it('puts last the sentence with words harder than the word itself, and leaves out fragments', () => {
    expect(examples.get('1:会')!.map(e => e[2])).toEqual([11, 10, 13])
    expect(examples.get('3')!.map(e => e[2])).toEqual([13])
  })
  it('gives no sentence in which the word is written in other kanji', () => {
    const one = [card('5', '開ける', 5)]
    const got = pickExamples(one, [sent(20, '席を空けてください。', [['5', '空けて']]), sent(21, '窓を開けてください。', [['5', '開けて']]), sent(22, 'ドアをあけてください。', [['5', 'あけて']])], new Map())
    expect(got.examples.get('5')!.map(e => e[2])).toEqual([21, 22])
  })
  it('says where the word is', () => {
    const [ja, , , from, to] = examples.get('2')![0]
    expect(ja.slice(from, to)).toBe('事故')
  })
  it('counts what has none', () => {
    expect(notes.none).toEqual([])
    expect(notes.perLevel[5]).toEqual([2, 2])
  })
})
