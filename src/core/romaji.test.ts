// Adapted from kanly (https://github.com/stared/kanly, src/romaji.test.ts), Copyright (c) 2026 Piotr Migdał, MIT License.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import type { Index } from '../data/types.ts'
import { meant } from './meaning.ts'
import { reads, romaji } from './romaji.ts'

it('romaji', () => {
  expect(['ジン', 'ニン', 'ひと', 'ちが.う', 'コウ', 'キョウ', 'シュウ', 'おも.う', 'ジュウ', 'チョウ', 'あそ.ぶ', 'ケン', 'ゲンイン'].map(r => romaji(r, /^[ァ-ヶー]+$/.test(r))))
    .toEqual(['jin', 'nin', 'hito', 'chigau', 'kō', 'kyō', 'shū', 'omou', 'jū', 'chō', 'asobu', 'ken', "gen'in"])
})

it('takes a typed reading in romaji or kana, strict on long vowels', () => {
  for (const [typed, kana] of [['nihongo', 'にほんご'], ['nihonngo', 'にほんご'], ['NIHONGO', 'にほんご'], ['にほんご', 'にほんご'], ['ニホンゴ', 'にほんご'],
    ['gakkou', 'がっこう'], ['gakkō', 'がっこう'], ['matcha', 'まっちゃ'], ['maccha', 'まっちゃ'], ['zyuu', 'じゅう'], ['jyuu', 'じゅう'], ['juu', 'じゅう'],
    ['toukyou', 'とうきょう'], ['tōkyō', 'とうきょう'], ['onna', 'おんな'], ["on'na", 'おんな'], ['onnna', 'おんな'], ["shin'ai", 'しんあい'], ['shinnai', 'しんあい'],
    ['genin', 'げんいん'], ['genin', 'げにん'], ['tsuzuku', 'つづく'], ['tuduku', 'つづく'], ['hu', 'ふ'], ['sensei', 'せんせい'], ['ookii', 'おおきい'], ['ōkii', 'おおきい'],
    ['akarui', 'あか.るい'], ['kon\'yaku', 'こんやく'], ['konnyaku', 'こんにゃく'], ['biiru', 'ビール'], ['びーる', 'ビール'], ['ビール', 'ビール']])
    expect(reads(typed, kana), `${typed} = ${kana}`).toBe(true)
  for (const [typed, kana] of [['tokyo', 'とうきょう'], ['gako', 'がっこう'], ['nihon', 'にほんご'], ['nihongoo', 'にほんご'], ['obasan', 'おばあさん'], ['kite', 'きって'], ['', 'に'], ['日本語', 'にほんご']])
    expect(reads(typed, kana), `${typed} ≠ ${kana}`).toBe(false)
})

it('takes letters as an input method or a phone gives them, and a line of macrons at once', () => {
  for (const [typed, kana] of [['ｍｅｉ', 'めい'], ['ﾒｲ', 'めい'], ['kō', 'こう'], ['kô', 'こう'], ['on’na', 'おんな'], ['Tōkyō', 'とうきょう'], ['ō', 'おう'], ['ō', 'おお'], [' mei ', 'めい']])
    expect(reads(typed, kana), `${typed} = ${kana}`).toBe(true)
  for (const typed of ['-', '.', ' ', '- -']) expect(reads(typed, 'めい', true), `"${typed}" is nothing typed`).toBe(false)
  const t0 = performance.now()
  expect(reads('ō'.repeat(20), 'おう')).toBe(false)
  expect(reads('Kyō wa Tōkyō kara Kyōto e ikimashō. Sorekara Ōsaka de kōhī o nomimashō', 'きょう', true)).toBe(false)
  expect(performance.now() - t0).toBeLessThan(50)
})

it('finds a reading from its first letters', () => {
  for (const [typed, kana] of [['m', 'めい'], ['me', 'めい'], ['mei', 'めい'], ['sh', 'しょう'], ['sho', 'しょう'], ['shō', 'しょう'], ['ka', 'かんがえる'], ['kan', 'かんがえる'], ['kang', 'かんがえる'], ['gak', 'がっこう'], ['めi', 'めい']])
    expect(reads(typed, kana, true), `${typed}… ${kana}`).toBe(true)
  for (const [typed, kana] of [['mei', 'め'], ['mo', 'めい'], ['shu', 'しょう'], ['x', 'めい']])
    expect(reads(typed, kana, true), `${typed}… ≠ ${kana}`).toBe(false)
})

it('reads back every reading of the words and kanji as romaji() writes it', () => {
  const index = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../data/built/index.json'), 'utf8')) as Index
  const all = new Set([...index.w.r.flatMap(r => r ? r.split('|') : []), ...index.w.f.filter((_, i) => !index.w.r[i]), ...index.k.on.flatMap(r => r ? r.split(',') : []), ...index.k.kun.flatMap(r => r ? r.split(',') : [])])
  expect(all.size).toBeGreaterThan(9000)
  // what is not kana has no romaji: これ等 is asked as it is written, and has a reading of its own
  const bad = [...all].filter(r => /^[ぁ-ゖァ-ヺー.\-]+$/.test(r) && (!reads(romaji(r), r) || !reads(romaji(r, true), r) || !reads(r, r)))
  expect(bad).toEqual([])
})

it('takes a typed meaning as the glosses give it, slips of the keyboard and all', () => {
  const gloss = "to vomit; to throw up; (one's) life; truth, in fact; possible"
  for (const typed of ['vomit', 'to vomit', 'Throw up', 'throw-up', 'life', "one's life", 'truth, in fact', 'vomit; life', 'vomit / life', 'possibel', 'posible', 'vomitt'])
    expect(meant(typed, gloss), typed).toBe(true)
  for (const typed of ['', ' ', 'spit', 'truth', 'impossible', 'vomit, spit', 'lift', 'wife', 'throw'])
    expect(meant(typed, gloss), typed).toBe(false)
  expect(meant('ten thousand', '10,000; ten thousand')).toBe(true)
  expect(meant('10000', '10,000; ten thousand')).toBe(true)
  expect(meant('cafe', 'café')).toBe(true)
  expect(meant('real', 'truth', 'real; actual')).toBe(true)
})
