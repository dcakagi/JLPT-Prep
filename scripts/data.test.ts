// What must hold of the built data, whatever the sources say next time.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasKanji, isKana, kanjiOf } from '../src/core/ja.ts'
import { CHUNK, type Index, type KanjiDetail, type WordDetail } from '../src/data/types.ts'

const dir = path.join(import.meta.dirname, '../data')
const read = <T>(name: string) => JSON.parse(readFileSync(path.join(dir, 'built', name), 'utf8')) as T
const index = read<Index>('index.json')
const { k, w } = index
const kanji = [...k.ch]
const perLevel = (levels: string) => [5, 4, 3, 2, 1].map(l => [...levels].filter(x => +x === l).length)

describe('built data', () => {
  it('has a full row for every item', () => {
    for (const column of [k.l, k.u, k.on, k.kun, k.g, k.sc]) expect(column.length).toBe(kanji.length)
    for (const column of [w.f, w.r, w.g, w.l, w.p, w.u]) expect(column.length).toBe(w.id.length)
    expect(k.g.every(Boolean) && w.g.every(Boolean) && w.f.every(Boolean)).toBe(true)
    expect(/^[1-5]+$/.test(k.l) && /^[1-5]+$/.test(w.l)).toBe(true)
    expect(/^[nviadx]+$/.test(w.p)).toBe(true)
    expect(Math.max(...w.g.map(g => g.length))).toBeLessThan(100)
  })

  it('has about as many items per level as when it was last looked at', () => {
    // N5..N1. The lists are estimates, and the dictionary moves: a tenth either way is no surprise, more is
    const near = (got: number[], was: number[]) => got.forEach((n, i) => { expect(n).toBeGreaterThan(was[i] * 0.9); expect(n).toBeLessThan(was[i] * 1.1) })
    near(perLevel(k.l), [93, 185, 401, 460, 1176])
    near(perLevel(w.l), [672, 632, 1669, 1774, 3085])
  })

  it('has every jōyō kanji, and every kanji a word is asked in', () => {
    expect(new Set(kanji).size).toBe(kanji.length)
    const have = new Set(kanji)
    for (const ch of '一人分無的誰俺鬱') expect(have.has(ch), ch).toBe(true)
    expect(kanji.length).toBeGreaterThanOrEqual(2136)
    const missing = w.f.filter((_, i) => w.r[i]).flatMap(kanjiOf).filter(ch => !have.has(ch))
    expect(missing).toEqual([])
  })

  it('has rows in order of difficulty: by level, then the more useful first', () => {
    for (const { l, u } of [k, w]) for (let i = 1; i < l.length; i++) {
      expect(+l[i]).toBeLessThanOrEqual(+l[i - 1])
      if (l[i] === l[i - 1]) expect(u[i]).toBeGreaterThanOrEqual(u[i - 1])
    }
  })

  it('has readings for what is asked in kanji, and none for what is asked in kana', () => {
    w.f.forEach((form, i) => {
      if (hasKanji(form)) {
        expect(w.r[i], form).not.toBe('')
        for (const r of w.r[i].split('|')) expect([...r].every(isKana), `${form} ${r}`).toBe(true)
      } else expect(w.r[i], form).toBe('')
    })
    kanji.forEach((ch, i) => expect(k.on[i] || k.kun[i], ch).toBeTruthy())
  })

  it('keeps every id it ever had', () => {
    const ids = [...kanji.map(ch => `k:${ch}`), ...w.id.map(id => `w:${id}`)]
    expect(new Set(ids).size).toBe(ids.length)
    const listed = readFileSync(path.join(dir, 'ids.txt'), 'utf8').split('\n').filter(Boolean)
    expect(listed).toEqual([...ids].sort())
    const aliases = existsSync(path.join(dir, 'aliases.json')) ? JSON.parse(readFileSync(path.join(dir, 'aliases.json'), 'utf8')) as Record<string, string | null> : {}
    for (const to of Object.values(aliases)) if (to) expect(ids).toContain(to)
  })

  it('has the details of every item, in files of the size the app expects', () => {
    const files = readdirSync(path.join(dir, 'built'))
    for (const [key, n] of [['k', kanji.length], ['w', w.id.length]] as const) {
      const chunks = files.filter(f => f.startsWith(`${key}-`)).sort()
      expect(chunks.length).toBe(Math.ceil(n / CHUNK[key]))
      let rows = 0
      for (const [c, file] of chunks.entries()) {
        const items = read<(WordDetail | KanjiDetail)[]>(file)
        expect(items.length).toBe(Math.min(CHUNK[key], n - c * CHUNK[key]))
        for (const item of items) {
          if ('s' in item) { expect(item.s.length).toBeGreaterThan(0); expect(item.s[0].g.length).toBeGreaterThan(0) }
          else expect(item.m.length).toBeGreaterThan(0)
        }
        rows += items.length
      }
      expect(rows).toBe(n)
    }
  })

  it('is small', () => {
    const size = (name: string) => readFileSync(path.join(dir, 'built', name)).length
    expect(size('index.json')).toBeLessThan(1.5e6)
    expect(readdirSync(path.join(dir, 'built')).reduce((a, f) => a + size(f), 0)).toBeLessThan(12e6)
  })
})
