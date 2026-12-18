import { readFileSync } from 'node:fs'
import path from 'node:path'
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { pKnown } from '../core/placement.ts'
import { GRAMMAR, KANJI, WORD } from '../core/queue.ts'
import { DAY, MIN, SHAKY, status } from '../core/srs.ts'
import { edge, makeData, shown } from '../data/deck.ts'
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
  it('has every item once: kanji, then words, then grammar', () => {
    expect(data.deck.n).toBe(data.kanji.length + data.index.w.id.length + data.index.g.id.length)
    expect(data.at.size).toBe(data.deck.n)
    expect(data.deck.kind[0]).toBe(KANJI)
    expect(data.deck.kind[data.from[WORD]]).toBe(WORD)
    expect(data.deck.kind[data.from[GRAMMAR]]).toBe(GRAMMAR)
    expect(data.deck.kind[data.deck.n - 1]).toBe(GRAMMAR)
    const g = data.at.get('g:2:～ざるを得ない')!
    expect(shown(data, g)).toMatchObject({ kind: GRAMMAR, form: '～ざるを得ない', level: 2, readings: [] })
    expect(shown(data, g).gloss).toContain('no choice but to')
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
    // its turn has come, or all but: a card more useful than anything new of its kind is asked a little sooner
    expect(s.dueIn(a.i, now)).toBeLessThan(MIN / DAY)
  })

  it('carries a card whose item is gone, and finds one that was renamed', async () => {
    const store = memoryStore()
    const card = { m: { s: 5, t: T0 }, r: { s: 3, t: T0 }, n: 3, l: 0, k0: 1, g: 0.25, c: T0 }
    await store.write([{ store: 'cards', key: 'w:0:gone', value: card }, { store: 'cards', key: 'w:old-name', value: card }])
    const s = await Session.open(data, store, { 'w:old-name': 'w:1206730:学校' }, T0)
    expect(s.orphans.has('w:0:gone')).toBe(true)
    expect(s.study.cards[data.at.get('w:1206730:学校')!]).toEqual(card)
    expect(exportBackup(s, T0).cards['w:0:gone']).toEqual(card)
  })
})

describe('an answer taken back, and a kanji named', () => {
  const school = data.at.get('w:1206730:学校')!, [gaku, kou] = data.deck.parts[school]!

  /** A learner who knows 学校 and its kanji, a month later. */
  async function knower() {
    const store = openStore(`amend-${Math.random()}`), s = await Session.open(data, await store, {}, T0)
    await s.setLevel(2)
    await s.mark([school, gaku, kou], true, T0)
    return { s, store: await store, later: T0 + 30 * DAY }
  }

  it('judges a review anew: as if the first judgement had not been', async () => {
    const a = { i: school, kind: 'review' as const }
    const one = await knower(), two = await knower()
    await one.s.answer(a, { meaning: false, other: true }, one.later)
    expect(status(one.s.study.cards[school])).toBe('learning')
    expect(one.s.today(one.later)).toEqual({ n: 1, ok: 0, fresh: 0 })
    await one.s.amend(a, right)
    await two.s.answer(a, right, two.later)
    // the same memories as a learner judged right at once (their first memories differ by chance, so compare how each moved)
    for (const i of [school, gaku, kou]) {
      expect(status(one.s.study.cards[i])).toBe('known')
      expect(one.s.study.cards[i]!.m.t).toBe(two.s.study.cards[i]!.m.t)
      expect(one.s.study.cards[i]!.l).toBe(0)
    }
    expect(one.s.today(one.later)).toEqual({ n: 1, ok: 1, fresh: 0 })
    // and it is what was written
    const again = await Session.open(data, one.store, {}, one.later)
    expect(again.study.cards[school]).toEqual(one.s.study.cards[school])
    expect(again.today(one.later).ok).toBe(1)
  })

  it('judges anew only the last answer', async () => {
    const { s, later } = await knower()
    const a = { i: school, kind: 'review' as const }
    await s.answer(a, wrong, later)
    await s.answer({ i: gaku, kind: 'review' }, right, later + MIN)
    const was = s.study.cards[school]
    await s.amend(a, right)
    expect(s.study.cards[school]).toBe(was)
  })

  it('sends a kanji named after a miss back to be learned, in what was missed', async () => {
    const { s, store, later } = await knower()
    await s.answer({ i: school, kind: 'review' }, { meaning: true, other: false }, later)
    await s.tripped(kou, ['r'], later)
    expect(status(s.study.cards[kou], 'r')).toBe('learning')
    expect(status(s.study.cards[kou], 'm')).toBe('known')
    expect(status(s.study.cards[gaku])).toBe('known')
    expect((await Session.open(data, store, {}, later)).study.cards[kou]).toEqual(s.study.cards[kou])
    // soon it is asked by itself, not through a word
    let now = later + 2 * MIN, met = false
    for (let q = 0; q < 6 && !met; q++, now += 20_000) {
      const a = s.next(now, { fresh: false })
      if (!a) break
      if (a.i === kou) { met = true; expect(a.via).toBeUndefined() } else await s.answer(a, right, now)
    }
    expect(met).toBe(true)
  })

  it('takes a kanji never asked, named after a miss, as not known', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    expect(s.study.cards[gaku]).toBeUndefined()
    expect(s.reads('学')).toBe(true)
    await s.tripped(gaku, ['r'], T0)
    expect(status(s.study.cards[gaku])).toBe('learning')
    expect(s.reads('学')).toBe(false)
  })
})

describe('a right answer graded, once the card is seen', () => {
  /** A learner at N2, and the first question asked of them: an item never seen. */
  async function start() {
    const store = memoryStore(), s = await Session.open(data, store, {}, T0)
    await s.setLevel(2)
    const a = s.next(T0)!
    expect(a.kind).toBe('new')
    return { s, store, a }
  }

  it('hard: a guess is a miss, for the card, the level and the day', async () => {
    const one = await start(), two = await start()
    await one.s.answer(one.a, right, T0, 0.5)
    expect(status(one.s.study.cards[one.a.i])).toBe('known')
    await one.s.amend(one.a, { ...right, grade: 'hard' })
    // as a learner who said at once they did not know it
    await two.s.answer({ i: one.a.i, kind: 'new' }, wrong, T0, 0.5)
    expect(one.s.study.cards[one.a.i]).toEqual(two.s.study.cards[one.a.i])
    expect(status(one.s.study.cards[one.a.i])).toBe('learning')
    expect(one.s.study.places).toEqual(two.s.study.places)
    expect(one.s.study.fits).toEqual(two.s.study.fits)
    expect(one.s.today(T0)).toEqual({ n: 1, ok: 0, fresh: 1 })
    // and it is what was written
    const again = await Session.open(data, one.store, {}, T0)
    expect(again.study.cards[one.a.i]).toEqual(two.s.study.cards[one.a.i])
    expect(again.study.fits).toEqual(two.s.study.fits)
    expect(again.today(T0).ok).toBe(0)
  })

  it('medium: known for the level, but asked again within the day; and graded anew, as it was', async () => {
    const one = await start(), two = await start()
    await one.s.answer(one.a, right, T0, 0.5)
    await two.s.answer({ i: one.a.i, kind: 'new' }, right, T0, 0.5)
    const easy = one.s.study.cards[one.a.i]!
    await one.s.amend(one.a, { ...right, grade: 'medium' })
    const c = one.s.study.cards[one.a.i]!
    expect(c.m.s).toBe(SHAKY * 1.25)
    expect(easy.m.s).toBeGreaterThan(30)
    expect(one.s.dueIn(one.a.i, T0)).toBeLessThan(3 / 24)
    expect(one.s.study.fits).toEqual(two.s.study.fits)
    expect(one.s.study.places).toEqual(two.s.study.places)
    expect(one.s.today(T0)).toEqual({ n: 1, ok: 1, fresh: 1 })
    expect((await Session.open(data, one.store, {}, T0)).study.cards[one.a.i]).toEqual(c)
    await one.s.amend(one.a, { ...right, grade: 'hard' })
    await one.s.amend(one.a, right)
    expect(one.s.study.cards[one.a.i]).toEqual(easy)
    expect(one.s.study.fits).toEqual(two.s.study.fits)
    expect(one.s.today(T0).ok).toBe(1)
  })

  it('says beforehand when each grade would bring the item back, and changes nothing by it', async () => {
    const { s, a } = await start()
    await s.answer(a, right, T0, 0.5)
    const cards = [...s.study.cards], fits = [...s.study.fits], ll = s.study.places.map(p => p.ll.slice())
    const [hard, medium, easy] = (['hard', 'medium', 'easy'] as const).map(g => s.dueIf(a, g, T0)!)
    expect(hard).toBeLessThan(5 * MIN / DAY)
    expect(medium).toBeGreaterThan(hard)
    expect(easy).toBeGreaterThan(10 * medium)
    expect(easy).toBe(s.dueIn(a.i, T0))
    expect(s.study.cards).toEqual(cards)
    expect(s.study.fits).toEqual(fits)
    expect(s.study.places.map(p => p.ll)).toEqual(ll)
    await s.amend(a, { ...right, grade: 'medium' })
    expect(s.dueIn(a.i, T0)).toBe(medium)
    // of an answer that is no longer the last, nothing
    const b = s.next(T0 + MIN)!
    await s.answer(b, right, T0 + MIN)
    expect(s.dueIf(a, 'hard', T0 + MIN)).toBeUndefined()
    await s.amend(a, { ...right, grade: 'hard' })
    expect(s.dueIn(a.i, T0)).toBe(medium)
  })

  it('of a review: medium keeps the memory as it was and credits no kanji; hard is a miss', async () => {
    const school = data.at.get('w:1206730:学校')!, [gaku, kou] = data.deck.parts[school]!
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    await s.mark([school, gaku, kou], true, T0)
    const later = T0 + 30 * DAY, a = { i: school, kind: 'review' as const }, was = s.study.cards[school]!, kanji = s.study.cards[gaku]
    await s.answer(a, right, later)
    expect(s.study.cards[school]!.m.s).toBeGreaterThan(was.m.s)
    expect(s.study.cards[gaku]).not.toEqual(kanji)                       // easy: its kanji were read too
    await s.amend(a, { ...right, grade: 'medium' })
    expect(s.study.cards[school]!.m).toEqual({ s: was.m.s, t: later })
    expect(s.study.cards[school]!.r).toEqual({ s: was.r!.s, t: later })
    expect(s.study.cards[gaku]).toEqual(kanji)
    expect(s.today(later)).toEqual({ n: 1, ok: 1, fresh: 0 })
    await s.amend(a, { ...right, grade: 'hard' })
    expect(status(s.study.cards[school])).toBe('learning')
    expect(s.study.cards[school]!.l).toBe(1)
    expect(status(s.study.cards[gaku])).toBe('known')                    // a miss counts against the word alone
    expect(s.today(later)).toEqual({ n: 1, ok: 0, fresh: 0 })
  })
})

describe('what the learner hides', () => {
  const pattern = data.at.get('g:2:～ざるを得ない')!

  it('is an item never asked again, new or as a card, until it is shown again', async () => {
    const store = memoryStore()
    const s = await Session.open(data, store, {}, T0)
    await s.setLevel(2)
    await s.set({ on: [false, false, true] })
    const a = s.next(T0)!
    await s.hide([a.i], true)
    expect(s.hidden(a.i)).toBe(true)
    expect(s.next(T0)!.i).not.toBe(a.i)
    // a card that is hidden is not asked either, however long ago it was learned
    const b = s.next(T0)!
    await s.answer(b, wrong, T0)
    await s.hide([b.i], true)
    for (let q = 0, now = T0 + DAY; q < 50; q++, now += MIN) { const x = s.next(now, { fresh: false }); expect(x?.i).not.toBe(b.i); if (!x) break; await s.answer(x, right, now) }
    // and stays hidden through a restart
    const again = await Session.open(data, store, {}, T0 + DAY)
    expect([again.hidden(a.i), again.hidden(b.i), again.hid.size]).toEqual([true, true, 2])
    await again.hide([a.i], false)
    expect(again.next(T0 + DAY)!.i).toBe(a.i)
    await again.showAll()
    expect(again.hid.size).toBe(0)
  })

  it('is a sentence flagged for an item, kept by its number', async () => {
    const store = memoryStore()
    const s = await Session.open(data, store, {}, T0)
    await s.flag(pattern, 1234, true)
    await s.flag(pattern, '雨だ。', true)
    await s.flag(pattern, 1234, true)
    expect(s.flagsOf(pattern)).toEqual(['雨だ。', 1234])
    const again = await Session.open(data, store, {}, T0)
    expect(again.flagsOf(pattern)).toEqual(['雨だ。', 1234])
    await again.flag(pattern, 1234, false)
    await again.flag(pattern, '雨だ。', false)
    expect(again.flags).toEqual({})
  })

  it('travels in a backup, and two devices\' are put together', async () => {
    const phoneStore = memoryStore(), deskStore = memoryStore()
    const phone = await Session.open(data, phoneStore, {}, T0), desk = await Session.open(data, deskStore, {}, T0)
    await phone.flag(pattern, 1, true); await phone.hide([pattern], true)
    await desk.flag(pattern, 2, true); await desk.flag(3, 5, true); await desk.hide([7], true)
    const file = parseBackup(JSON.stringify(exportBackup(phone, T0)))
    await importBackup(desk, deskStore, file, 'merge')
    const both = await Session.open(data, deskStore, {}, T0)
    expect(both.flagsOf(pattern).sort()).toEqual([1, 2])
    expect(both.flagsOf(3)).toEqual([5])
    expect([both.hidden(pattern), both.hidden(7)]).toEqual([true, true])
    await importBackup(both, deskStore, file, 'replace')
    const only = await Session.open(data, deskStore, {}, T0)
    expect(only.flags).toEqual(phone.flags)
    expect([only.hidden(pattern), only.hidden(7)]).toEqual([true, false])
  })
})

describe('a check of what is taken as known', () => {
  /** A number generator that is the same every time. */
  const seeded = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  it('samples a level evenly: only what was never asked, is not hidden, and is taken as known', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    const pool: number[] = []
    for (let i = data.from[WORD]; i < data.from[WORD + 1]; i++) if (data.level[i] === 4) pool.push(i)
    await s.hide(pool.slice(0, 50), true)
    await s.mark(pool.slice(50, 100), true, T0)
    const list = s.sample(WORD, 4, 20, seeded(7))
    expect(list).toHaveLength(20)
    expect(new Set(list).size).toBe(20)
    for (const i of list) expect(data.level[i] === 4 && data.deck.kind[i] === WORD && !s.hidden(i) && !s.study.cards[i], shown(data, i).form).toBe(true)
    // one from each twentieth of what is left, easiest to hardest; and not in that order
    const left = pool.slice(100), share = left.length / 20
    expect([...list].sort((a, b) => a - b).map((i, j) => Math.floor(left.indexOf(i) / share) === j)).not.toContain(false)
    expect(list).not.toEqual([...list].sort((a, b) => a - b))
    // nothing of a level above the learner's is taken as known, and so nothing of it is checked
    expect(s.sample(WORD, 1, 20, seeded(7)).every(i => pKnown(data.deck.x[i], s.study.fits[WORD]) > 0.5)).toBe(true)
    expect(s.sample(GRAMMAR, 5, 500, seeded(7)).length).toBe(data.index.g.l.split('5').length - 1)
  })
  it('makes a card of each answer, and the level learns from it as from any first answer', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    const [a, b, c] = s.sample(WORD, 3, 3, seeded(3)), mu = s.study.fits[WORD].mu
    await s.answer({ i: a, kind: 'new' }, right, T0)
    expect(status(s.study.cards[a])).toBe('known')
    expect(s.dueIn(a, T0)).toBeGreaterThan(30)                 // what was taken as known, and is: not asked again for long
    await s.answer({ i: b, kind: 'new' }, wrong, T0)
    await s.answer({ i: c, kind: 'new' }, wrong, T0)
    expect(status(s.study.cards[b])).toBe('learning')
    expect(s.study.fits[WORD].mu).toBeLessThan(mu)
    expect(s.sample(WORD, 3, 5000, seeded(3))).not.toContain(a)
  })
})

describe('what the learner stars', () => {
  const pattern = data.at.get('g:2:～ざるを得ない')!, word = data.at.get('w:1206730:学校')!, kanji = data.kanji.indexOf('学')
  const seeded = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32

  it('is listed, the last starred first, by kind and level, and through a restart', async () => {
    const store = memoryStore()
    const s = await Session.open(data, store, {}, T0)
    await s.star([word], true, T0)
    await s.star([pattern], true, T0 + MIN)
    await s.star([kanji], true, T0 + 2 * MIN)
    expect([s.starred(word), s.starred(pattern), s.starred(kanji), s.starred(word + 1)]).toEqual([true, true, true, false])
    expect(s.starredIn()).toEqual([kanji, pattern, word])
    expect(s.starredIn(GRAMMAR)).toEqual([pattern])
    expect(s.starredIn(undefined, 2)).toEqual([pattern])
    expect(s.starredIn(WORD, 1)).toEqual([])
    // starred again, it keeps its place; with its star off it is gone, and starred anew it is the last starred
    await s.star([word], true, T0 + 3 * MIN)
    expect(s.starredIn()).toEqual([kanji, pattern, word])
    await s.star([pattern], false, T0 + 4 * MIN)
    const again = await Session.open(data, store, {}, T0 + DAY)
    expect(again.starredIn()).toEqual([kanji, word])
    expect(again.starred(pattern)).toBe(false)
    await again.star([pattern, word], true, T0 + DAY)
    expect(again.starredIn()).toEqual([pattern, kanji, word])
    // a star changes nothing of what is asked
    expect(again.study.cards.some(Boolean)).toBe(false)
  })

  it('is gone through least known first, without what is hidden', async () => {
    const s = await Session.open(data, memoryStore(), {}, T0)
    await s.setLevel(2)
    const n1 = data.level.indexOf(1, data.from[WORD]), easy = data.from[WORD]
    const mine = [word, easy, n1, n1 + 1, pattern, kanji]
    await s.star(mine, true, T0)
    await s.hide([n1 + 1], true)
    await s.answer({ i: pattern, kind: 'new', own: true }, wrong, T0)
    const now = T0 + DAY
    // all of them when they are few, in no order
    expect(s.weakest(s.starredIn(), 20, now, seeded(1)).sort((a, b) => a - b)).toEqual([kanji, easy, word, n1, pattern].sort((a, b) => a - b))
    expect(s.weakest(s.starredIn(), 20, now, seeded(1))).not.toEqual(s.weakest(s.starredIn(), 20, now, seeded(2)))
    // of more than a round holds: what was missed a day ago, and what lies above the level and was never asked
    expect(s.weakest(s.starredIn(), 2, now, seeded(1)).sort((a, b) => a - b)).toEqual([n1, pattern].sort((a, b) => a - b))
    // nothing to go through when all of it is hidden
    await s.hide(mine, true)
    expect(s.weakest(s.starredIn(), 20, now, seeded(1))).toEqual([])
  })

  it('makes a card of each answer, and the level does not learn from what the learner chose', async () => {
    const store = memoryStore()
    const s = await Session.open(data, store, {}, T0)
    await s.setLevel(2)
    const hard = Array.from({ length: 12 }, (_, j) => data.level.indexOf(1, data.from[WORD]) + 40 * j)
    const mu = s.study.fits[WORD].mu, asked = s.study.places[WORD].n
    for (const i of hard) await s.answer({ i, kind: 'new', own: true }, right, T0)
    expect(hard.every(i => status(s.study.cards[i]) === 'known')).toBe(true)
    expect([s.study.fits[WORD].mu, s.study.places[WORD].n]).toEqual([mu, asked])
    expect(s.today(T0)).toEqual({ n: 12, ok: 12, fresh: 12 })
    // the same answers to what the app had chosen do move it
    const t = await Session.open(data, memoryStore(), {}, T0)
    await t.setLevel(2)
    for (const i of hard) await t.answer({ i, kind: 'new' }, right, T0)
    expect(t.study.fits[WORD].mu).toBeGreaterThan(mu)
    // and a review of a starred card is a review as any other
    await s.answer({ i: hard[0], kind: 'review', own: true }, wrong, T0 + DAY)
    expect(status(s.study.cards[hard[0]])).toBe('learning')
    const again = await Session.open(data, store, {}, T0 + DAY)
    expect(again.study.fits[WORD].mu).toBe(mu)
    expect(status(again.study.cards[hard[0]])).toBe('learning')
  })

  it('travels in a backup; of two devices, the one that said so last is right', async () => {
    const phoneStore = memoryStore(), deskStore = memoryStore()
    const phone = await Session.open(data, phoneStore, {}, T0), desk = await Session.open(data, deskStore, {}, T0)
    await phone.star([word, pattern], true, T0)
    await desk.star([pattern, kanji], true, T0 + MIN)
    await desk.star([pattern], false, T0 + 2 * MIN)      // taken off on the desk after the phone starred it
    await desk.star([7], true, T0); await desk.star([7], false, T0 + MIN)
    await phone.star([7], true, T0 + 3 * MIN)            // and starred on the phone after the desk took it off
    const file = parseBackup(JSON.stringify(exportBackup(phone, T0 + DAY)))
    await importBackup(desk, deskStore, file, 'merge')
    const both = await Session.open(data, deskStore, {}, T0 + DAY)
    expect(both.starredIn()).toEqual([7, kanji, word])
    expect(both.starred(pattern)).toBe(false)
    await importBackup(both, deskStore, file, 'replace')
    const only = await Session.open(data, deskStore, {}, T0 + DAY)
    expect(only.starredIn()).toEqual([7, word, pattern])
    // a backup from before there were stars, or a damaged one, has none
    const old = parseBackup(JSON.stringify({ ...exportBackup(phone, T0 + DAY), stars: undefined }))
    await importBackup(only, deskStore, old, 'replace')
    expect((await Session.open(data, deskStore, {}, T0 + DAY)).starredIn()).toEqual([])
    const odd = parseBackup(JSON.stringify({ ...exportBackup(phone, T0 + DAY), stars: { [data.id[word]]: 'yes', [data.id[kanji]]: T0, x: 0 } }))
    await importBackup(only, deskStore, odd, 'replace')
    expect((await Session.open(data, deskStore, {}, T0 + DAY)).starredIn()).toEqual([kanji])
  })
})

describe('the flashcard pile', () => {
  const word = data.at.get('w:1206730:学校')!, kanji = data.kanji.indexOf('学'), pattern = data.at.get('g:2:～ざるを得ない')!

  /** A learner at N2 who has answered some questions, and what Learn holds of them. */
  async function learner(store = memoryStore()) {
    const s = await Session.open(data, store, {}, T0)
    await s.setLevel(2)
    const end = await study(s, 30, edge(data, WORD, 2), T0)
    const learn = () => JSON.stringify([s.study.cards, s.study.fits, s.study.places.map(p => [...p.ll]), s.days, s.meta])
    return { s, store, end, learn }
  }

  it('is put in by hand, flipped, taken out and put back; outlasts a restart; and moves nothing in Learn', async () => {
    const { s, store, end, learn } = await learner()
    const before = learn()
    await s.toPile([word, kanji, pattern], true, end)
    expect([s.inPile(word), s.inPile(kanji), s.inPile(pattern), s.inPile(word + 1)]).toEqual([true, true, true, false])
    expect(s.pileItems()).toEqual([kanji, word, pattern])                 // the last put in first; at once, in order
    await s.toPile([word], true, end + MIN)                               // in already: stays as it was
    expect(s.pile[data.id[word]]).toEqual({ t: end })
    // flipped: kept, to be seen again soon; a sitting begins with that, then what has gone longest unseen
    await s.flipped(word, 'keep', end + 2 * MIN)
    await s.flipped(pattern, 'soon', end + 3 * MIN)
    expect(s.sitting()).toEqual([pattern, kanji, word])
    // taken out, and put back
    const was = await s.flipped(kanji, 'out', end + 4 * MIN)
    expect(s.inPile(kanji)).toBe(false)
    await s.putBack(kanji, was)
    expect(s.pile[data.id[kanji]]).toEqual({ t: end })
    // what is hidden stays in the pile, and is not flipped
    await s.hide([pattern], true)
    expect(s.pileItems()).toContain(pattern)
    expect(s.sitting()).toEqual([kanji, word])
    const again = await Session.open(data, store, {}, end)
    expect(again.pile).toEqual(s.pile)
    // nothing of it is a question: no card, level or day moved
    expect(learn()).toBe(before)
    expect(JSON.stringify(again.study.cards)).toBe(JSON.stringify(s.study.cards))
  })

  it('is suggested to in batches: not what is in it, nor what was left out, until three months later', async () => {
    const { s, end, learn } = await learner()
    const before = learn(), now = end + DAY
    const first = s.suggest(now).map(x => x.i)
    expect(first).toHaveLength(20)
    const [yes, no] = [first.slice(0, 12), first.slice(12)]
    await s.toPile(yes, true, now)
    await s.toPile(no, false, now)
    expect(s.pileItems().sort()).toEqual([...yes].sort())
    expect(no.some(i => s.inPile(i))).toBe(false)
    const next = s.suggest(now + MIN).map(x => x.i)
    expect(next).toHaveLength(20)
    expect(next.some(i => first.includes(i))).toBe(false)
    // left out three months ago: suggested again (of what Learn has no card of: what it finds hard is ranked by
    // how much is remembered now, which three months change); and taken out by hand, as left out
    expect(s.suggest(now + 89 * DAY).some(x => no.includes(x.i))).toBe(false)
    const later = s.suggest(now + 90 * DAY).map(x => x.i), uncarded = no.filter(i => !s.study.cards[i])
    expect(uncarded.length).toBeGreaterThan(2)
    expect(uncarded.every(i => later.includes(i))).toBe(true)
    expect(yes.some(i => later.includes(i))).toBe(false)
    await s.toPile([yes[0]], false, now + 90 * DAY)
    expect(s.suggest(now + 90 * DAY).map(x => x.i)).not.toContain(yes[0])
    expect(learn()).toBe(before)
  })

  it('is suggested to as many of each kind as last set, whatever Learn studies; the counts outlast a restart', async () => {
    const store = memoryStore()
    const { s, end } = await learner(store)
    expect(s.settings.batch).toEqual([5, 10, 5])
    await s.set({ batch: [8, 0, 0], on: [false, true, true] })
    const batch = s.suggest(end)
    expect(batch).toHaveLength(8)
    expect(batch.every(x => data.deck.kind[x.i] === KANJI)).toBe(true)
    expect(s.suggest(end, [0, 3, 1]).map(x => data.deck.kind[x.i])).toEqual([WORD, WORD, WORD, GRAMMAR])
    const again = await Session.open(data, store, {}, end)
    expect(again.settings.batch).toEqual([8, 0, 0])
    // counts that cannot be read are the batch's own
    await store.write([{ store: 'kv', key: 'settings', value: { ...again.settings, batch: [1, 'x', 2] } }])
    expect((await Session.open(data, store, {}, end)).settings.batch).toEqual([5, 10, 5])
  })

  it('travels in a backup; of two devices, the one that did something last is right', async () => {
    const phoneStore = memoryStore(), deskStore = memoryStore()
    const phone = await Session.open(data, phoneStore, {}, T0), desk = await Session.open(data, deskStore, {}, T0)
    await phone.toPile([word, pattern], true, T0)
    await desk.toPile([pattern, kanji], true, T0 + MIN)
    await desk.flipped(pattern, 'out', T0 + 2 * MIN)                     // taken out on the desk after the phone put it in
    await desk.toPile([7], true, T0); await desk.toPile([7], false, T0 + MIN)
    await phone.toPile([7], true, T0 + 3 * MIN)                          // and put in on the phone after the desk took it out
    await phone.flipped(word, 'keep', T0 + 4 * MIN)
    const file = parseBackup(JSON.stringify(exportBackup(phone, T0 + DAY)))
    await importBackup(desk, deskStore, file, 'merge')
    const both = await Session.open(data, deskStore, {}, T0 + DAY)
    expect(both.pileItems().sort((a, b) => a - b)).toEqual([7, kanji, word].sort((a, b) => a - b))
    expect(both.inPile(pattern)).toBe(false)
    expect(both.pile[data.id[word]]).toEqual({ t: T0, seen: T0 + 4 * MIN })
    await importBackup(both, deskStore, file, 'replace')
    expect((await Session.open(data, deskStore, {}, T0 + DAY)).pile).toEqual(phone.pile)
    // a backup from before there was a pile has none, and one damaged in part keeps what can be read
    await importBackup(both, deskStore, parseBackup(JSON.stringify({ ...exportBackup(phone, T0 + DAY), pile: undefined })), 'replace')
    expect((await Session.open(data, deskStore, {}, T0 + DAY)).pile).toEqual({})
    const odd = parseBackup(JSON.stringify({ ...exportBackup(phone, T0 + DAY), pile: { [data.id[word]]: { t: 'x' }, [data.id[kanji]]: { t: T0 } } }))
    await importBackup(both, deskStore, odd, 'replace')
    expect((await Session.open(data, deskStore, {}, T0 + DAY)).pileItems()).toEqual([kanji])
  })
})

describe('a pattern that has gained sentences to be filled in', () => {
  it('is asked both ways from then on: its card takes what was known of the meaning for the use', async () => {
    const i = data.at.get('g:2:～ざるを得ない')!
    expect(data.deck.two[i]).toBe(1)
    const store = memoryStore()
    // a card made when the pattern was asked for its meaning only
    await store.write([{ store: 'cards', key: data.id[i], value: { m: { s: 40, t: T0 }, n: 1, l: 0, k0: 1, g: 0.25, c: T0 } }])
    const s = await Session.open(data, store, {}, T0 + DAY)
    const c = s.study.cards[i]!
    expect(c.r).toEqual({ s: 40, t: T0 })
    expect(c.k0).toBe(3)
    // one whose meaning was known only from the choices stays so
    const j = data.deck.two.findIndex((two, j) => two === 1 && data.deck.kind[j] === GRAMMAR && j !== i)
    await store.write([{ store: 'cards', key: data.id[j], value: { m: { s: 1, t: T0 }, n: 1, l: 0, k0: 5, g: 0.25, c: T0 } }])
    expect((await Session.open(data, store, {}, T0 + DAY)).study.cards[j]!.k0).toBe(7)
    // and each memory moves by its own answer
    await s.answer({ i, kind: 'review' }, { meaning: true, other: false }, T0 + 30 * DAY)
    expect(s.study.cards[i]!.m.s).toBeGreaterThan(40)
    expect(s.study.cards[i]!.r!.s).toBeLessThan(1)
    expect(status(s.study.cards[i])).toBe('learning')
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
