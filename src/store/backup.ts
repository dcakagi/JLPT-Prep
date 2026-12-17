// Progress as one file: to keep a copy, and to carry it between devices. Nothing is sent anywhere.
import { cleanPile, later, type Pile } from '../core/pile.ts'
import { MUS, TS, type Placement } from '../core/placement.ts'
import { KINDS } from '../core/queue.ts'
import { lastAsked, type Card } from '../core/srs.ts'
import type { Put, Store } from './db.ts'
import type { Day, Flags, Meta, Session, Settings, Stars } from './session.ts'

type SavedPlace = { start: Placement['start']; ll: number[]; n: number }
export type Backup = {
  app: 'jlpt-prep'; v: 1; at: number
  cards: Record<string, Card>
  settings: Settings
  places: SavedPlace[]
  days: Record<string, Day>
  meta: Meta
  /** Sentences flagged as bad examples, per item; and the items hidden. */
  flags?: Flags
  off?: string[]
  /** The learner's notes, per item. */
  notes?: Record<string, string>
  /** What the learner starred, and what they took the star off, each with its time. */
  stars?: Stars
  /** The flashcard pile: what is in it and what was taken out, each with its time. */
  pile?: Pile
}

export function exportBackup(s: Session, now: number): Backup {
  const cards: Record<string, Card> = Object.fromEntries(s.orphans)
  s.study.cards.forEach((c, i) => { if (c) cards[s.data.id[i]] = c })
  return {
    app: 'jlpt-prep', v: 1, at: now, cards, settings: s.settings, days: s.days, meta: { ...s.meta, backup: now },
    flags: s.flags, off: [...s.hid], notes: s.notes, stars: s.stars, pile: s.pile,
    // rounded: the fit does not need sixteen digits, and the file is a third the size
    places: s.study.places.map(p => ({ start: p.start, n: p.n, ll: Array.from(p.ll, v => Math.round(v * 1e4) / 1e4) })),
  }
}

const isMem = (m: unknown) => !!m && typeof m === 'object' && Number.isFinite((m as Card['m']).s) && (m as Card['m']).s > 0 && Number.isFinite((m as Card['m']).t)
const isCard = (c: unknown): c is Card => !!c && typeof c === 'object' && isMem((c as Card).m) && ((c as Card).r === undefined || isMem((c as Card).r))
  && Number.isFinite((c as Card).n) && Number.isFinite((c as Card).c)

/** A backup file's text as a backup, or an error that says what is wrong with it. */
export function parseBackup(text: string): Backup {
  let b: Backup
  try { b = JSON.parse(text) as Backup } catch { throw new Error('This is not a backup file: it is not JSON.') }
  if (!b || b.app !== 'jlpt-prep') throw new Error('This file is not a JLPT Prep backup.')
  if (b.v !== 1) throw new Error(`This backup is from a newer version of the app (format ${b.v}). Update the app, then import it.`)
  if (!b.cards || typeof b.cards !== 'object') throw new Error('This backup has no cards.')
  for (const [name, c] of Object.entries(b.cards)) if (!isCard(c)) throw new Error(`This backup is damaged: the card ${name} cannot be read.`)
  return b
}

const names = (list: unknown): string[] => Array.isArray(list) ? list.filter(x => typeof x === 'string') : []
const flagsOf = (f: unknown): Flags => Object.fromEntries(Object.entries(f && typeof f === 'object' ? f : {})
  .filter(([, list]) => Array.isArray(list)).map(([name, list]) => [name, (list as unknown[]).filter(k => typeof k === 'number' || typeof k === 'string') as (number | string)[]]))

const notesOf = (n: unknown): Record<string, string> => Object.fromEntries(Object.entries(n && typeof n === 'object' ? n : {}).filter(([, text]) => typeof text === 'string' && text))

const starsOf = (x: unknown): Stars => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([, at]) => typeof at === 'number' && Number.isFinite(at) && at !== 0)) as Stars

const toPlace = (p: SavedPlace | undefined): Placement | undefined =>
  p && p.start && Array.isArray(p.ll) && p.ll.length === TS.length * MUS.length ? { start: p.start, n: p.n, ll: Float64Array.from(p.ll) } : undefined

/** Writes a backup into the store. replace: this device's progress is dropped for the backup's. merge: of each
 * card the one asked more recently is kept, of each day the fuller count, and of each level's answers the longer
 * record; what was set on this device stays, what either hid or flagged is hidden and flagged, the notes of both
 * are kept, and an item is starred or not, and in the flashcard pile or not, by whichever device said so last. Returns how many cards the backup had,
 * and how many were taken.
 * The session in memory is stale afterwards: open it again. */
export async function importBackup(s: Session, store: Store, b: Backup, how: 'replace' | 'merge'): Promise<{ had: number; taken: number }> {
  const puts: Put[] = []
  const mine = new Map<string, Card>(s.orphans)
  s.study.cards.forEach((c, i) => { if (c) mine.set(s.data.id[i], c) })
  let taken = 0
  for (const [name, card] of Object.entries(b.cards)) {
    const have = how === 'merge' ? mine.get(name) : undefined
    if (have && lastAsked(have) >= lastAsked(card)) continue
    puts.push({ store: 'cards', key: name, value: card })
    taken++
  }
  const places = (b.places ?? []).map(toPlace)
  if (how === 'replace') {
    await store.clear('cards')
    await store.clear('kv')
    puts.push({ store: 'kv', key: 'settings', value: b.settings }, { store: 'kv', key: 'days', value: b.days ?? {} }, { store: 'kv', key: 'meta', value: b.meta })
    for (const k of KINDS) if (places[k]) puts.push({ store: 'kv', key: `place:${k}`, value: places[k] })
    puts.push({ store: 'kv', key: 'flags', value: flagsOf(b.flags) }, { store: 'kv', key: 'off', value: names(b.off) }, { store: 'kv', key: 'notes', value: notesOf(b.notes) })
    puts.push({ store: 'kv', key: 'stars', value: starsOf(b.stars) }, { store: 'kv', key: 'pile', value: cleanPile(b.pile) })
  } else {
    // a note written on both devices: this device's stays
    puts.push({ store: 'kv', key: 'notes', value: { ...notesOf(b.notes), ...s.notes } })
    // a star given or taken off on both devices: the later of the two stands
    const stars: Stars = { ...s.stars }
    for (const [name, at] of Object.entries(starsOf(b.stars))) if (Math.abs(at) > Math.abs(stars[name] ?? 0)) stars[name] = at
    puts.push({ store: 'kv', key: 'stars', value: stars })
    // an item put in the pile or taken out on both devices: the later of the two stands
    const pile: Pile = { ...s.pile }
    for (const [name, p] of Object.entries(cleanPile(b.pile))) pile[name] = later(pile[name], p)!
    puts.push({ store: 'kv', key: 'pile', value: pile })
    const flags: Flags = { ...s.flags }
    for (const [name, list] of Object.entries(flagsOf(b.flags))) flags[name] = [...new Set([...(flags[name] ?? []), ...list])]
    puts.push({ store: 'kv', key: 'flags', value: flags }, { store: 'kv', key: 'off', value: [...new Set([...s.hid, ...names(b.off)])] })
    const days = { ...s.days }
    for (const [day, d] of Object.entries(b.days ?? {})) if (!days[day] || d.n > days[day].n) days[day] = d
    puts.push({ store: 'kv', key: 'days', value: days })
    puts.push({ store: 'kv', key: 'meta', value: { ...s.meta, created: Math.min(s.meta.created, b.meta?.created ?? Infinity) } })
    for (const k of KINDS) if (places[k] && places[k].n > s.study.places[k].n) puts.push({ store: 'kv', key: `place:${k}`, value: places[k] })
    // a device not yet set up takes the backup's settings: the level above all
    if (s.settings.level === undefined && b.settings) puts.push({ store: 'kv', key: 'settings', value: b.settings })
  }
  await store.write(puts)
  return { had: Object.keys(b.cards).length, taken }
}
