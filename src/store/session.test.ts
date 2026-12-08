import { readFileSync } from 'node:fs'
import path from 'node:path'
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { pKnown } from '../core/placement.ts'
import { KANJI, WORD } from '../core/queue.ts'
import { DAY, MIN, status } from '../core/srs.ts'
import { edge, makeData } from '../data/deck.ts'
import type { Index } from '../data/types.ts'
import { exportBackup, importBackup, parseBackup } from './backup.ts'
import { memoryStore, openStore } from './db.ts'
import { dayOf, Session } from './session.ts'

const data = makeData(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../data/built/index.json'), 'utf8')) as Index)
const T0 = Date.UTC(2026, 11, 8, 12)
const right = { meaning: true, other: true }, wrong = { meaning: false, other: false }

/** A learner who answers `n` questions: right when the item is below `upTo` on the scale, wrong above. */
async function study(s: Session, n: number, upTo: number, from: number) {
  let now = from
  for (let q = 0; q < n; q++) {
    const a = s.next(now)
    if (!a) break
    await s.answer(a, data.deck.x[a.via ?? a.i] < upTo ? right : wrong, now)
    now += 10_000
  }
  return now
}

describe('the deck from the index', () => {
  it('has every item once, kanji then words', () => {
    expect(data.deck.n).toBe(data.kanji.length + data.index.w.id.length)
    expect(data.at.size).toBe(data.deck.n)
    expect(data.deck.kind[0]).toBe(KANJI)
    expect(data.deck.kind[data.from[WORD]]).toBe(WORD)
  })
  it('ties a word to its kanji, and not a word asked in kana', () => {
    const w = data.at.get('w:1206730:学校')!
    expect(data.deck.parts[w]!.map(k => data.kanji[k])).toEqual(['学', '校'])
    expect(data.deck.usedIn[data.kanji.indexOf('学')]).toContain(w)
    const kana = data.from[WORD] + data.index.w.f.indexOf('あなた')
    expect(data.deck.two[kana]).toBe(0)
    expect(data.deck.parts[kana]).toBeUndefined()
  })
  it('puts a declared level past the easier levels', () => {
    const n2 = edge(data, WORD, 2), n1 = edge(data, WORD, 1)
    expect(n2).toBeGreaterThan(edge(data, WORD, 3))
    expect(n1).toBeGreaterThan(n2)
    const firstN1 = data.level.indexOf(1, data.from[WORD])
    expect(pKnown(data.deck.x[firstN1], { mu: n2, T: 200 })).toBeLessThan(0.5)
    expect(pKnown(data.deck.x[data.from[WORD]], { mu: n2, T: 200 })).toBeGreaterThan(0.99)
    expect(edge(data, WORD, 0)).toBeLessThan(0)
  })
})

describe('a session', () => {
  it('asks a learner at N2 about N2 and N1, not about 人', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    const asked: number[] = []
    let now = T0
    for (let q = 0; q < 60; q++) {
      const a = s.next(now)!
      asked.push(a.i)
      await s.answer(a, right, now)
      now += 10_000
    }
    const levels = asked.map(i => data.level[i])
    expect(levels.filter(l => l <= 2).length).toBeGreaterThan(50)
    expect(asked).not.toContain(data.kanji.indexOf('人'))
    expect(s.today(now)).toMatchObject({ n: 60, ok: 60 })
  })

  it('keeps everything through a restart', async () => {
    const store = await openStore('test-restart')
    const s = await Session.open(data, store, {}, T0)
    await s.setLevel(2)
    await s.set({ pace: 0.7, every: 5 })
    const end = await study(s, 80, edge(data, WORD, 2), T0)
    const again = await Session.open(data, store, {}, end)
    expect(again.settings).toEqual(s.settings)
    expect(again.days).toEqual(s.days)
    expect(again.meta).toEqual(s.meta)
    expect(again.study.cards).toEqual(s.study.cards)
    expect(again.study.fits).toEqual(s.study.fits)
    expect(again.next(end)).toEqual(s.next(end))
    expect(dayOf(T0)).toMatch(/^2026-12-0[89]$/)
  })

  it('brings back what was missed in the same sitting, and what was learned days later', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    const a = s.next(T0)!
    await s.answer(a, wrong, T0)
    expect(status(s.study.cards[a.i])).toBe('learning')
    let now = T0, back = false
    for (let q = 0; q < 40 && !back; q++) {
      now += 20_000
      const b = s.next(now)!
      if (b.i === a.i) back = true
      else await s.answer(b, right, now)
    }
    expect(back).toBe(true)
    expect(now - T0).toBeLessThan(15 * MIN)
    expect(s.dueIn(a.i, now)).toBe(0)
  })

  it('carries a card whose item is gone, and finds one that was renamed', async () => {
    const store = memoryStore()
    const card = { m: { s: 5, t: T0 }, n: 3, l: 0, k0: 1, g: 0.25, c: T0 }
    await store.write([{ store: 'cards', key: 'w:0:gone', value: card }, { store: 'cards', key: 'w:old-name', value: card }])
    const s = await Session.open(data, store, { 'w:old-name': 'w:1206730:学校' }, T0)
    expect(s.orphans.has('w:0:gone')).toBe(true)
    expect(s.study.cards[data.at.get('w:1206730:学校')!]).toEqual(card)
    expect(exportBackup(s, T0).cards['w:0:gone']).toEqual(card)
  })
})

describe('a backup', () => {
  it('restores everything on another device', async () => {
    const a = await Session.open(data, memoryStore(), {}, T0)
    await a.setLevel(2)
    const end = await study(a, 120, edge(data, WORD, 2), T0)
    const file = JSON.stringify(exportBackup(a, end))
    expect(file.length).toBeLessThan(200_000)

    const store = memoryStore()
    const b = await Session.open(data, store, {}, end)
    const { had, taken } = await importBackup(b, store, parseBackup(file), 'replace')
    expect(taken).toBe(had)
    const c = await Session.open(data, store, {}, end)
    expect(c.study.cards).toEqual(a.study.cards)
    expect(c.settings).toEqual(a.settings)
    expect(c.days).toEqual(a.days)
    for (const k of [0, 1, 2]) { expect(c.study.fits[k].mu).toBeCloseTo(a.study.fits[k].mu, 2); expect(c.study.places[k].n).toBe(a.study.places[k].n) }
  })

  it('merges two devices: of each card, the one asked last', async () => {
    const phoneStore = memoryStore(), deskStore = memoryStore()
    const phone = await Session.open(data, phoneStore, {}, T0)
    await phone.setLevel(2)
    const mid = await study(phone, 40, edge(data, WORD, 2), T0)
    // the desk starts from the phone's backup, and both go on apart
    const desk0 = await Session.open(data, deskStore, {}, mid)
    await importBackup(desk0, deskStore, parseBackup(JSON.stringify(exportBackup(phone, mid))), 'replace')
    const desk = await Session.open(data, deskStore, {}, mid)
    await study(desk, 60, Infinity, mid + DAY)   // further on: it knows all it is asked
    await study(phone, 30, edge(data, WORD, 2), mid + 2 * DAY)

    const before = [...phone.study.cards]
    await importBackup(phone, phoneStore, parseBackup(JSON.stringify(exportBackup(desk, mid + 3 * DAY))), 'merge')
    const both = await Session.open(data, phoneStore, {}, mid + 3 * DAY)
    const last = (c: { m: { t: number }; r?: { t: number } } | undefined) => c ? Math.max(c.m.t, c.r?.t ?? 0) : -1
    for (let i = 0; i < data.deck.n; i++) {
      const p = before[i], d = desk.study.cards[i]
      if (!p && !d) { expect(both.study.cards[i]).toBeUndefined(); continue }
      expect(both.study.cards[i]).toEqual(last(d) > last(p) ? d : p)
    }
    expect(both.study.cards.filter(Boolean).length).toBeGreaterThan(before.filter(Boolean).length)
    expect(both.settings.level).toBe(2)
  })

  it('refuses what is not a backup, and says why', () => {
    expect(() => parseBackup('hello')).toThrow(/not JSON/)
    expect(() => parseBackup('{"app":"other"}')).toThrow(/not a JLPT Prep backup/)
    expect(() => parseBackup('{"app":"jlpt-prep","v":2,"cards":{}}')).toThrow(/newer version/)
    expect(() => parseBackup('{"app":"jlpt-prep","v":1,"cards":{"k:日":{"m":{"s":-1,"t":0}}}}')).toThrow(/damaged/)
  })
})
