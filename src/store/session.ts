// One learner's progress: the cards, the level of each kind, what was set, and the count of each day. Kept in
// memory while the app runs, and written after every answer.
import { BATCH, cleanPile, flip, free, isIn, MOST, order, suggest, type Counts, type Flip, type Pile, type Place, type Suggestion } from '../core/pile.ts'
import { fit, MUS, pKnown, place, restart, TS, type Fit, type Placement } from '../core/placement.ts'
import { due, KANJI, KINDS, knows, next, owed, standing, type Ask, type Kind, type Standing } from '../core/queue.ts'
import { DAY, lapse, status, type Aspect, type Card, type Grade } from '../core/srs.ts'
import { counted, first, mark, review, type Result, type Study } from '../core/study.ts'
import { edge, type Data } from '../data/deck.ts'
import { itemId } from '../data/types.ts'
import type { Put, Store } from './db.ts'

/** level: the level declared, 5 to 1, or 0 for a beginner; unset until the first run.
 * on: the kinds studied (kanji, words, grammar); mix: how often a new item of each kind leads.
 * pace: above 0 more new items against reviews, below 0 fewer (queue.ts).
 * every: at least one new item in this many questions, however many cards wait; 0 for no such floor.
 * typing: type the answers of words that are known, not choose them.
 * batch: how many kanji, words and grammar patterns a batch of flashcard suggestions has (core/pile.ts). Apart
 * from what Learn studies. */
export type Settings = {
  level?: number
  on: [boolean, boolean, boolean]
  mix: [number, number, number]
  pace: number
  every: number
  typing: boolean
  batch: Counts
}
/** How likely a kanji never asked must be known, for sentences to leave its furigana out. */
const READS = 0.8

export const DEFAULTS: Settings = { on: [true, true, true], mix: [1, 4, 2], pace: 0, every: 10, typing: true, batch: BATCH }
/** Counts as kept, or the batch's own where they cannot be read: three whole numbers from 0 to MOST. */
const goodBatch = (b: unknown): b is Counts => Array.isArray(b) && b.length === 3 && b.every(n => Number.isInteger(n) && n >= 0 && n <= MOST)

/** A day's count: questions, those all right, and new items among them. */
export type Day = { n: number; ok: number; fresh: number }
/** What the learner does not want shown again: per item (by name), its sentences, each by its number at Tatoeba or
 * by its words (quiz/cloze.ts, sentenceKey). Kept with the progress and in backups, from where the sentences that
 * are bad examples can be taken out of the data for good. */
export type Flags = Record<string, (number | string)[]>
/** What the learner starred, by the item's name: when it was starred, or below zero, when its star was taken off.
 * The time is kept for both, so that when two devices are put together the later of the two says which it is. */
export type Stars = Record<string, number>

/** seed: fixes this learner's random choices; sinceNew: questions since the last new item; backup: when progress
 * was last exported; nudged: when the reminder to export it was last put off. */
export type Meta = { seed: number; created: number; sinceNew: number; backup?: number; nudged?: number }

/** A backup is worth a reminder once there are this many cards, none was made for this long, and the reminder was
 * not put off more recently than that. */
const WORTH_KEEPING = 30, BACKUP_EVERY = 14 * DAY, PUT_OFF_FOR = 7 * DAY

/** The day of a moment, as the learner's calendar has it: 2026-12-08. */
export function dayOf(now: number): string {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const DAYS_KEPT = 800

const placeKey = (k: Kind) => `place:${k}`
const goodPlace = (p: unknown): p is Placement => !!p && typeof p === 'object' && (p as Placement).ll instanceof Float64Array
  && (p as Placement).ll.length === TS.length * MUS.length && !!(p as Placement).start

export class Session {
  readonly data: Data
  readonly store: Store
  readonly study: Study
  settings: Settings
  days: Record<string, Day>
  meta: Meta
  /** Cards kept under names the data does not have (an item since removed): carried along, and into backups. */
  orphans = new Map<string, Card>()
  flags: Flags = {}
  /** What the learner wrote on a card, by the item's name. */
  notes: Record<string, string> = {}
  /** The names of the items the learner hid: never asked. Those the data has are marked in study.off. */
  hid = new Set<string>()
  /** The items the learner starred, to find again and go through (see Stars). */
  stars: Stars = {}
  /** The flashcard pile: what is in it, and what was taken out (core/pile.ts). Apart from what Learn asks. */
  pile: Pile = {}
  /** Rises with every change, for whatever shows the session. */
  version = 0
  private listeners = new Set<() => void>()

  private constructor(data: Data, store: Store, settings: Settings, meta: Meta, days: Record<string, Day>, places: Study['places']) {
    this.data = data; this.store = store; this.settings = settings; this.meta = meta; this.days = days
    this.study = {
      deck: data.deck, cards: Array(data.deck.n), places, fits: [fit(places[0]), fit(places[1]), fit(places[2])],
      on: [...settings.on], mix: [...settings.mix], pace: settings.pace, tau: 0, seed: meta.seed,
    }
  }

  /** aliases: names that items had before, with the name each has now (null: removed on purpose). */
  static async open(data: Data, store: Store, aliases: Record<string, string | null> = {}, now = Date.now()): Promise<Session> {
    const [cards, kv] = await Promise.all([store.all<Card>('cards'), store.all<unknown>('kv')])
    const settings = { ...DEFAULTS, ...(kv.get('settings') as Partial<Settings> | undefined) }
    if (!goodBatch(settings.batch)) settings.batch = BATCH
    const meta = (kv.get('meta') as Meta | undefined) ?? { seed: (Math.random() * 2 ** 32) >>> 0, created: now, sinceNew: 0 }
    const days = (kv.get('days') as Record<string, Day> | undefined) ?? {}
    const places = KINDS.map(k => {
      const saved = kv.get(placeKey(k))
      return goodPlace(saved) ? saved : place(edge(data, k, settings.level ?? 0))
    }) as Study['places']
    const s = new Session(data, store, settings, meta, days, places)
    for (const [name, card] of cards) {
      const i = data.at.get(name) ?? data.at.get(aliases[name] ?? '')
      if (i === undefined || s.study.cards[i]) s.orphans.set(name, card)
      // an item that has gained a second memory since its card was made (a pattern that now has the sentences to
      // be filled in): what is known of the first is taken for the second, until it is asked
      else s.study.cards[i] = data.deck.two[i] && !card.r ? { ...card, r: { ...card.m }, k0: card.k0 & 1 ? card.k0 | 2 : card.k0 } : card
    }
    const flags = kv.get('flags')
    if (flags && typeof flags === 'object') s.flags = flags as Flags
    const notes = kv.get('notes')
    if (notes && typeof notes === 'object') s.notes = notes as Record<string, string>
    const stars = kv.get('stars')
    if (stars && typeof stars === 'object') s.stars = stars as Stars
    s.pile = cleanPile(kv.get('pile'))
    const hid = kv.get('off')
    if (Array.isArray(hid)) s.hid = new Set(hid.filter(name => typeof name === 'string'))
    s.study.off = new Uint8Array(data.deck.n)
    for (const name of s.hid) { const i = data.at.get(name); if (i !== undefined) s.study.off[i] = 1 }
    return s
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private changed() { this.version++; for (const fn of this.listeners) fn() }

  /** What to ask now. fresh: false asks no new item. */
  next(now: number, of: { fresh?: boolean } = {}): Ask | undefined {
    return next(this.study, now, { ...of, owed: owed(this.meta.sinceNew, this.settings.every) })
  }

  /** For a check of what is taken as known: up to n items of a kind and level that are taken as known and were
   * never asked, spread evenly from the easiest of them to the hardest, in no order. Chosen here and not by the
   * learner, so the answers say how the whole of the level stands. */
  sample(kind: Kind, level: number, n: number, rnd: () => number = Math.random): number[] {
    const d = this.data, pool: number[] = []
    for (let i = d.from[kind]; i < d.from[kind + 1]; i++)
      if (d.level[i] === level && !this.hidden(i) && standing(this.study, i) === 'assumed') pool.push(i)
    const out = pool.length <= n ? pool : Array.from({ length: n }, (_, j) => pool[Math.floor((j + rnd()) * pool.length / n)])
    for (let j = out.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [out[j], out[k]] = [out[k], out[j]] }
    return out
  }

  /** The last answer, and what it could move as it was before it: what it takes to judge it anew. before: the
   * cards; place, fit: for a first quiz the level learned from, of its kind; rnd: what spread its memory. */
  private last?: { a: Ask; r: Result; now: number; rnd: number; before: [number, Card | undefined][]; place?: Placement; fit?: Fit; ok: boolean }
  private allRight(a: Ask, r: Result) { const { meaning, other } = counted(r); return meaning && (other || !this.data.deck.two[a.via ?? a.i]) }

  /** After a question: the cards move, the day is counted, and all of it is written. */
  async answer(a: Ask, r: Result, now: number, rnd = Math.random()): Promise<void> {
    const fresh = a.kind === 'new', k = this.data.deck.kind[a.i] as Kind, teaches = fresh && !a.own
    const asked = a.via ?? a.i
    const before = [...new Set([asked, a.i, ...(this.data.deck.parts[asked] ?? [])])].map((i): [number, Card | undefined] => [i, this.study.cards[i]])
    const was = this.study.places[k]
    this.last = { a, r, now, rnd, before, ok: this.allRight(a, r), ...(teaches && { place: { ...was, ll: was.ll.slice() }, fit: this.study.fits[k] }) }
    const moved = fresh ? first(this.study, a.i, r, now, rnd, undefined, a.own) : review(this.study, a, r, now)
    const day = this.days[dayOf(now)] ??= { n: 0, ok: 0, fresh: 0 }
    day.n++
    if (this.allRight(a, r)) day.ok++
    if (fresh) day.fresh++
    this.meta.sinceNew = fresh ? 0 : this.meta.sinceNew + 1
    const keys = Object.keys(this.days)
    if (keys.length > DAYS_KEPT) for (const k of keys.sort().slice(0, keys.length - DAYS_KEPT)) delete this.days[k]
    this.changed()
    await this.store.write([
      ...this.cardPuts(moved), { store: 'kv', key: 'days', value: this.days }, { store: 'kv', key: 'meta', value: this.meta },
      ...(teaches ? [this.placePut(k)] : []),
    ])
  }

  /** The answer just given, judged anew: a meaning typed was right after all, in words the check does not know; or
   * the learner grades what was right, having seen the card (Result, grade). What the answer moved goes back to
   * where it was, the cards and, after a first quiz, the level, and moves by the new result. Only the last answer
   * can be. */
  async amend(a: Ask, r: Result): Promise<void> {
    const l = this.last
    if (!l || l.a !== a) return
    const k = this.data.deck.kind[a.i] as Kind
    for (const [i, c] of l.before) this.study.cards[i] = c
    if (l.place && l.fit) { this.study.places[k] = { ...l.place, ll: l.place.ll.slice() }; this.study.fits[k] = l.fit }
    if (a.kind === 'new') first(this.study, a.i, r, l.now, l.rnd, undefined, a.own)
    else review(this.study, a, r, l.now)
    const day = this.days[dayOf(l.now)], ok = this.allRight(a, r)
    if (day) day.ok += +ok - +l.ok
    l.ok = ok
    l.r = r
    this.changed()
    await this.store.write([
      ...this.cardPuts(l.before.map(([i]) => i).filter(i => this.study.cards[i])), { store: 'kv', key: 'days', value: this.days },
      ...(l.place ? [this.placePut(k)] : []),
    ])
  }

  /** In how many days the item of the last answer would come back (dueIn), were what was right in it graded so;
   * nothing if the answer is not the last. Nothing is changed. */
  dueIf(a: Ask, grade: Grade, now: number): number | undefined {
    const l = this.last
    if (!l || l.a !== a) return undefined
    const cards = [...this.study.cards], fits = [...this.study.fits] as Study['fits'], r = { ...l.r, grade }
    for (const [i, c] of l.before) cards[i] = c
    if (l.fit) fits[this.data.deck.kind[a.i]] = l.fit
    // as a first quiz chosen by the learner, which leaves the level alone: what was before is all its card needs
    const st: Study = { ...this.study, cards, fits }
    if (a.kind === 'new') first(st, a.i, r, l.now, l.rnd, undefined, true)
    else review(st, a, r, l.now)
    const c = cards[a.via ?? a.i]
    return c && due(c, now)
  }

  /** A kanji the learner names as what a word was missed for: its memory of what was missed falls as by a wrong
   * answer, so it is asked by itself again. One never asked, taken as known for its level, is now not known. */
  async tripped(k: number, of: Aspect[], now: number): Promise<void> {
    const c = this.study.cards[k]
    if (!c) return this.mark([k], false, now, true)
    this.study.cards[k] = of.reduce((card, aspect) => lapse(card, aspect, now), c)
    this.last = undefined
    this.changed()
    await this.store.write(this.cardPuts([k]))
  }

  /** Said outright: these items are known, or are not. asked: they were put before the learner by the app, not
   * looked up, and so the level learns from them too. */
  async mark(items: number[], known: boolean, now: number, asked = false): Promise<void> {
    const kinds = new Set<Kind>()
    this.last = undefined
    for (const i of items) { mark(this.study, i, known, now, Math.random(), asked); if (asked) kinds.add(this.data.deck.kind[i] as Kind) }
    this.changed()
    await this.store.write([...this.cardPuts(items), ...[...kinds].map(k => this.placePut(k))])
  }

  /** The level declared, for every kind: where the first answers are read from. Answers already given stay. */
  async setLevel(level: number): Promise<void> {
    this.last = undefined
    for (const k of KINDS) {
      const mu = edge(this.data, k, level), p = this.study.places[k]
      this.study.places[k] = p.n ? restart(p, mu) : place(mu)
      this.study.fits[k] = fit(this.study.places[k])
    }
    await this.set({ level }, KINDS.map(k => this.placePut(k)))
  }

  /** The sentences of an item the learner flagged. */
  flagsOf(i: number): (number | string)[] { return this.flags[this.data.id[i]] ?? [] }

  /** A sentence of an item is flagged as a bad example, or no longer: flagged, it is not shown or asked with. */
  async flag(i: number, sentence: number | string, on: boolean): Promise<void> {
    const name = this.data.id[i], rest = (this.flags[name] ?? []).filter(k => k !== sentence)
    const { [name]: _, ...others } = this.flags
    this.flags = on || rest.length ? { ...others, [name]: on ? [...rest, sentence] : rest } : others
    this.changed()
    await this.store.write([{ store: 'kv', key: 'flags', value: this.flags }])
  }

  noteOf(i: number): string { return this.notes[this.data.id[i]] ?? '' }

  /** The learner's own note on an item; an empty one is none. */
  async note(i: number, text: string): Promise<void> {
    const name = this.data.id[i], { [name]: _, ...others } = this.notes
    this.notes = text.trim() ? { ...others, [name]: text.trim() } : others
    this.changed()
    await this.store.write([{ store: 'kv', key: 'notes', value: this.notes }])
  }

  starred(i: number): boolean { return this.stars[this.data.id[i]] > 0 }

  /** Items get a star, or lose it. Starred, an item is listed under Browse and can be gone through as questions;
   * when it is asked otherwise does not change. */
  async star(items: number[], on: boolean, now: number): Promise<void> {
    const stars = { ...this.stars }
    for (const i of items) if (this.starred(i) !== on) stars[this.data.id[i]] = on ? now : -now
    this.stars = stars
    this.changed()
    await this.store.write([{ store: 'kv', key: 'stars', value: this.stars }])
  }

  /** What is starred, the last starred first: all of it, or of a kind, or of a level (1 to 5). */
  starredIn(kind?: Kind, level = 0): number[] {
    const out: [number, number][] = []
    for (const [name, at] of Object.entries(this.stars)) {
      const i = at > 0 ? this.data.at.get(name) : undefined
      if (i !== undefined && (kind === undefined || this.data.deck.kind[i] === kind) && (!level || this.data.level[i] === level)) out.push([i, at])
    }
    return out.sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i]) => i)
  }

  /** For a round of questions on items the learner chose: up to n of them, those least likely to be known now (a
   * card by its recall, what was never asked by the chance it was known before), in no order. What is hidden is
   * left out. */
  weakest(items: number[], n: number, now: number, rnd: () => number = Math.random): number[] {
    const out = items.filter(i => !this.hidden(i)).map(i => ({ i, p: knows(this.study, i, now), tie: rnd() }))
      .sort((a, b) => a.p - b.p || a.tie - b.tie).slice(0, n).map(x => x.i)
    for (let j = out.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [out[j], out[k]] = [out[k], out[j]] }
    return out
  }

  inPile(i: number): boolean { return isIn(this.pile[this.data.id[i]]) }

  /** What is in the flashcard pile, the last put in first. */
  pileItems(): number[] {
    const out: [number, number][] = []
    for (const [name, p] of Object.entries(this.pile)) {
      const i = isIn(p) ? this.data.at.get(name) : undefined
      if (i !== undefined) out.push([i, p.t])
    }
    return out.sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i]) => i)
  }

  /** Items are put in the flashcard pile, or taken out: by hand, or from a batch of suggestions, where what is left
   * unchecked is taken out too, so that it is not suggested again for a while. What is in already stays as it is. */
  async toPile(items: number[], on: boolean, now: number): Promise<void> {
    const pile = { ...this.pile }
    for (const i of items) {
      const name = this.data.id[i], p = pile[name]
      if (on && !isIn(p)) pile[name] = { t: now }
      else if (!on) pile[name] = { t: -now, ...(p?.seen !== undefined && { seen: p.seen }) }
    }
    await this.writePile(pile)
  }

  /** A flashcard flipped: kept, to be seen again soon, or taken out as known. Returns how it stood before, to undo. */
  async flipped(i: number, how: Flip, now: number): Promise<Place | undefined> {
    const name = this.data.id[i], was = this.pile[name]
    if (!isIn(was)) return was
    await this.writePile({ ...this.pile, [name]: flip(was!, how, now) })
    return was
  }

  /** An item's place in the pile put back as it was (flipped returned it): to undo what was done to it. */
  async putBack(i: number, was: Place | undefined): Promise<void> {
    const { [this.data.id[i]]: _, ...rest } = this.pile
    await this.writePile(was ? { ...rest, [this.data.id[i]]: was } : rest)
  }

  /** The flashcards of a sitting, in the order they are flipped (core/pile.ts, order). What is hidden is left out. */
  sitting(rnd: () => number = Math.random): number[] {
    return order(this.pileItems().filter(i => !this.hidden(i)).map(i => ({ i, p: this.pile[this.data.id[i]] })), rnd)
  }

  /** A batch of suggestions for the pile (core/pile.ts, suggest), of as many of each kind as `counts` says (by
   * default as the learner last set): not what is in it, nor what was taken out or left unchecked lately. */
  suggest(now: number, counts: readonly number[] = this.settings.batch): Suggestion[] {
    return suggest(this.study, i => free(this.pile[this.data.id[i]], now), now, counts)
  }

  private async writePile(pile: Pile): Promise<void> {
    this.pile = pile
    this.changed()
    await this.store.write([{ store: 'kv', key: 'pile', value: this.pile }])
  }

  /** For how many days progress has gone without a backup, if that is long enough to say so; else nothing. */
  backupDue(now: number): number | undefined {
    const since = now - (this.meta.backup ?? this.meta.created)
    if (since < BACKUP_EVERY || now - (this.meta.nudged ?? 0) < PUT_OFF_FOR) return undefined
    let cards = 0
    for (const c of this.study.cards) if (c && ++cards >= WORTH_KEEPING) return Math.floor(since / DAY)
    return undefined
  }

  hidden(i: number): boolean { return !!this.study.off?.[i] }

  /** An item is hidden, or shown again: hidden, it is never asked, new or as a card. Its card is kept. */
  async hide(items: number[], on: boolean): Promise<void> {
    for (const i of items) {
      if (on) this.hid.add(this.data.id[i]); else this.hid.delete(this.data.id[i])
      if (this.study.off) this.study.off[i] = +on
    }
    this.changed()
    await this.store.write([{ store: 'kv', key: 'off', value: [...this.hid] }])
  }

  /** Everything hidden is shown again: items, and sentences. */
  async showAll(): Promise<void> {
    this.hid.clear(); this.study.off?.fill(0); this.flags = {}
    this.changed()
    await this.store.write([{ store: 'kv', key: 'off', value: [] }, { store: 'kv', key: 'flags', value: {} }])
  }

  async set(some: Partial<Settings>, more: Put[] = []): Promise<void> {
    this.settings = { ...this.settings, ...some }
    this.study.on = [...this.settings.on]; this.study.mix = [...this.settings.mix]; this.study.pace = this.settings.pace
    this.changed()
    await this.store.write([{ store: 'kv', key: 'settings', value: this.settings }, ...more])
  }

  async setMeta(some: Partial<Meta>): Promise<void> {
    this.meta = { ...this.meta, ...some }
    this.changed()
    await this.store.write([{ store: 'kv', key: 'meta', value: this.meta }])
  }

  /** How many items of each kind stand how (queue.ts, standing). */
  counts(): Record<Standing, number>[] {
    const out = KINDS.map(() => ({ new: 0, assumed: 0, learning: 0, known: 0 }))
    for (let i = 0; i < this.data.deck.n; i++) out[this.data.deck.kind[i]][standing(this.study, i)]++
    return out
  }

  /** In how many days a card's turn comes, if nothing else is more worth asking: when 7% of it is lost. */
  dueIn(i: number, now: number): number | undefined {
    const c = this.study.cards[i]
    return c && due(c, now)
  }

  today(now: number): Day { return this.days[dayOf(now)] ?? { n: 0, ok: 0, fresh: 0 } }
  /** Whether a kanji is one the learner reads: learned here, or as likely as READS to be known for being below
   * their level. A sentence shows no furigana over these. */
  reads = (ch: string): boolean => {
    const k = this.data.at.get(itemId('k', ch))
    if (k === undefined) return false
    const c = this.study.cards[k]
    return c ? status(c, 'r') === 'known' : pKnown(this.data.deck.x[k], this.study.fits[KANJI]) >= READS
  }
  learning(): number { return this.study.cards.reduce((a, c) => a + (c && status(c) === 'learning' ? 1 : 0), 0) }

  private cardPuts(items: number[]): Put[] {
    return items.map(i => ({ store: 'cards' as const, key: this.data.id[i], value: this.study.cards[i] }))
  }
  private placePut(k: Kind): Put { return { store: 'kv', key: placeKey(k), value: this.study.places[k] } }
}
