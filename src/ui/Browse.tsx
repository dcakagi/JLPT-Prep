import { useEffect, useMemo, useState } from 'react'
import { toHiragana } from '../core/ja.ts'
import { GRAMMAR, KANJI, KINDS, standing, WORD, type Kind, type Standing } from '../core/queue.ts'
import { romaji } from '../core/romaji.ts'
import { shown, type Data } from '../data/deck.ts'
import { KEYS } from '../data/types.ts'
import { bare } from '../quiz/cloze.ts'
import type { Session } from '../store/session.ts'
import { CardView } from './CardView.tsx'
import { ROUND } from './Learn.tsx'
import { KIND_NAME, KINDS_NAME, levelName, STANDING_NAME } from './text.ts'
import { useSession } from './useSession.ts'

/** Every kind at once, where a kind is chosen. */
const ANY = -1
/** What is listed: a kind (or any), a level (0: all), how the items stand (or all, or those hidden, or those the
 * learner starred), and words to find. */
type Filter = { kind: Kind | typeof ANY; level: number; state: 'all' | Standing | 'hidden' | 'starred'; q: string }
const STATES: Filter['state'][] = ['all', 'new', 'learning', 'known', 'assumed', 'hidden', 'starred']
const STATE_NAME: Record<Filter['state'], string> = { all: 'Any standing', ...STANDING_NAME, hidden: 'Hidden', starred: 'Starred' }
/** A kind in an address: its letter, or `a` for any. */
const keyOf = (kind: Filter['kind']) => kind === ANY ? 'a' : KEYS[kind]

/** A filter as the rest of the address, and back: `w/1/learning/kakeru`. */
const toRest = (f: Filter) => [keyOf(f.kind), f.level, f.state, encodeURIComponent(f.q)].join('/')
function fromRest(rest: string): Filter | undefined {
  const [key, level, state, ...q] = rest.split('/')
  const kind = key === 'a' ? ANY : (KEYS as readonly string[]).indexOf(key)
  if (kind < 0 && key !== 'a') return undefined
  return { kind: kind as Filter['kind'], level: +level >= 1 && +level <= 5 ? +level : 0, state: (STATES as string[]).includes(state) ? state as Filter['state'] : 'all', q: q.join('/') }
}
/** Everything starred: what the list is turned to from wherever it was. */
const STARRED: Filter = { kind: ANY, level: 0, state: 'starred', q: '' }
/** The list as it was left, for coming back to it from another tab. */
let last: Filter = { kind: WORD, level: 0, state: 'all', q: '' }

/** What an item can be found by, in one line: as written, as read (kana and romaji), and its meaning. */
const HAY = new WeakMap<Data, string[]>()
function hay(d: Data): string[] {
  let all = HAY.get(d)
  if (!all) {
    all = Array.from({ length: d.deck.n }, (_, i) => {
      const me = shown(d, i), read = me.readings.map(r => toHiragana(r.replace('.', '')))
      return [me.form, me.kind === GRAMMAR ? bare(me.form) : '', ...read, ...read.slice(0, 2).map(r => romaji(r)), me.gloss].join('\t').toLowerCase()
    })
    HAY.set(d, all)
  }
  return all
}

const SHOWN = 60, MORE = 120
/** More than this many are not marked as not known at once: each is asked right away. */
const AT_ONCE = 100

/** Everything there is to learn, to look through: by kind, level and standing, or by a search. Any item opens as
 * its card. What is listed can be marked as known, or as not known, all at once.
 * What the learner starred is listed here too, the last starred first, and can be gone through as questions. */
export function Browse({ s, rest }: { s: Session; rest: string }) {
  useSession(s)
  const d = s.data
  const [f, setF] = useState<Filter>(() => fromRest(rest) ?? last)
  const [limit, setLimit] = useState(SHOWN)
  const [peek, setPeek] = useState<number>()
  const [said, setSaid] = useState<string>()
  const set = (some: Partial<Filter>) => { setF(was => ({ ...was, ...some })); setLimit(SHOWN); setSaid(undefined) }
  useEffect(() => { last = f; history.replaceState(null, '', `#browse/${toRest(f)}`) }, [f])

  // the items of the kind and level that match the search: what the counts are of
  const found = useMemo(() => {
    const q = f.q.trim().toLowerCase(), kana = toHiragana(q), all = q ? hay(d) : undefined
    const out: number[] = []
    for (let i = f.kind === ANY ? 0 : d.from[f.kind], end = f.kind === ANY ? d.deck.n : d.from[f.kind + 1]; i < end; i++) {
      if (f.level && d.level[i] !== f.level) continue
      if (all && !all[i].includes(q) && !all[i].includes(kana)) continue
      out.push(i)
    }
    return out
  }, [d, f.kind, f.level, f.q])
  const stands = (i: number): Exclude<Filter['state'], 'all' | 'starred'> => s.hidden(i) ? 'hidden' : standing(s.study, i)
  const counts: Record<string, number> = { new: 0, assumed: 0, learning: 0, known: 0, hidden: 0, starred: 0 }
  for (const i of found) { counts[stands(i)]++; if (s.starred(i)) counts.starred++ }
  // what is starred: the last starred first
  const list = f.state === 'all' ? found : f.state === 'starred' ? found.filter(i => s.starred(i)).sort((a, b) => s.stars[d.id[b]] - s.stars[d.id[a]]) : found.filter(i => stands(i) === f.state)

  // of the level listed, how much is taken as known without having been asked: what a check would sample
  let taken = 0
  if (f.level && f.kind !== ANY) for (let i = d.from[f.kind]; i < d.from[f.kind + 1]; i++) if (d.level[i] === f.level && !s.hidden(i) && standing(s.study, i) === 'assumed') taken++
  // all that is starred, whatever is listed; and of the kind and level listed, what a round of questions would be
  // drawn from: not what is hidden
  const stars = s.starredIn().length
  const toAsk = f.state === 'starred' ? s.starredIn(f.kind === ANY ? undefined : f.kind, f.level).filter(i => !s.hidden(i)).length : 0

  const unit = (n: number) => f.kind === ANY ? (n === 1 ? 'item' : 'items') : f.kind === KANJI ? 'kanji' : f.kind === WORD ? (n === 1 ? 'word' : 'words') : (n === 1 ? 'pattern' : 'patterns')
  // marking: as known, what is not yet; as not known, what is known or taken to be
  // several can be marked at once, once the list has been narrowed to them: never the whole of a kind
  const narrowed = list.length > 0 && (f.level !== 0 || f.state !== 'all' || f.q.trim() !== '')
  const toKnow = list.filter(i => !s.hidden(i) && standing(s.study, i) !== 'known')
  const toLearn = list.filter(i => !s.hidden(i) && (standing(s.study, i) === 'known' || standing(s.study, i) === 'assumed'))
  const mark = async (items: number[], known: boolean) => {
    const n = items.length.toLocaleString('en')
    const ask = known
      ? `Mark ${n} ${unit(items.length)} as known? They will not be asked for a long time.`
      : `Mark ${n} ${unit(items.length)} as not known? Each will be asked soon, and taught.`
    if (items.length > 3 && !confirm(ask)) return
    await s.mark(items, known, Date.now())
    setSaid(`${n} ${unit(items.length)} marked as ${known ? 'known' : 'not known'}.`)
  }
  const unstar = async (items: number[]) => {
    const n = items.length.toLocaleString('en')
    if (!confirm(`Take the star off ${n} ${unit(items.length)}?`)) return
    await s.star(items, false, Date.now())
    setSaid(`${n} ${unit(items.length)} no longer starred.`)
  }

  return (
    <section className="panel browse">
      <div className="title">
        <h1>Browse</h1>
        {/* to all that is starred from wherever the list is, and back to everything */}
        <button className={`starred ${f.state === 'starred' ? 'on' : ''}`} aria-pressed={f.state === 'starred'}
          title={f.state === 'starred' ? 'List everything again' : 'List what you starred'}
          onClick={() => set(f.state === 'starred' ? { state: 'all' } : STARRED)}>★ Starred{stars > 0 && ` (${stars.toLocaleString('en')})`}</button>
      </div>
      <div className="filters">
        <select aria-label="Kind" value={f.kind} onChange={e => set({ kind: +e.target.value as Filter['kind'] })}>
          <option value={ANY}>All kinds</option>
          {KINDS.map(k => <option key={k} value={k}>{KINDS_NAME[k]}</option>)}
        </select>
        <select aria-label="Level" value={f.level} onChange={e => set({ level: +e.target.value })}>
          <option value={0}>All levels</option>
          {[5, 4, 3, 2, 1].map(l => <option key={l} value={l}>{levelName(l)}</option>)}
        </select>
        <select aria-label="Standing" value={f.state} onChange={e => set({ state: e.target.value as Filter['state'] })}>
          {STATES.map(st => <option key={st} value={st}>{STATE_NAME[st]}{st !== 'all' && ` (${counts[st].toLocaleString('en')})`}</option>)}
        </select>
        <input className="find" type="search" aria-label="Search" placeholder="Search: 漢字, かな, romaji or English" value={f.q}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => set({ q: e.target.value })} />
      </div>
      <p className="muted small tally" role="status">
        {list.length.toLocaleString('en')} {unit(list.length)}
        {f.state === 'all' && found.length > 0 && <>: {(['known', 'learning', 'assumed', 'new'] as const).filter(st => counts[st]).map(st => `${counts[st].toLocaleString('en')} ${STANDING_NAME[st].toLowerCase()}`).join(', ')}{counts.hidden > 0 && `, ${counts.hidden} hidden`}</>}
      </p>
      {f.state === 'starred' && toAsk > 0 && <p className="small check">
        <a href={`#learn/starred/${keyOf(f.kind)}/${f.level}`}>Go through {toAsk === 1 ? 'it as a question' : toAsk > ROUND ? `them as questions, ${ROUND} at a time` : 'them as questions'}</a>
        <span className="muted">: {toAsk > ROUND ? 'those you remember least first' : 'in no order'}.</span>
      </p>}
      {narrowed && (toKnow.length > 0 || toLearn.length > 0 || (f.state === 'starred' && list.length > 1)) && (
        <div className="buttons">
          {toKnow.length > 0 && <button onClick={() => void mark(toKnow, true)}>I know {toKnow.length === 1 ? 'this one' : `these ${toKnow.length.toLocaleString('en')}`}</button>}
          {toLearn.length > 0 && <button disabled={toLearn.length > AT_ONCE} onClick={() => void mark(toLearn, false)}
            title={toLearn.length > AT_ONCE ? `Each is asked right away: narrow the list to ${AT_ONCE} or fewer` : undefined}>
            I don't know {toLearn.length === 1 ? 'this one' : `these ${toLearn.length.toLocaleString('en')}`}</button>}
          {f.state === 'starred' && list.length > 1 && <button onClick={() => void unstar(list)}>Take the star off these {list.length.toLocaleString('en')}</button>}
        </div>
      )}
      {said && <p className="verdict good" role="status">{said}</p>}
      {taken > 0 && <p className="muted small check">
        {taken.toLocaleString('en')} of {levelName(f.level)} {taken === 1 ? 'is' : 'are'} taken as known without having been asked.{' '}
        <a href={`#learn/check/${keyOf(f.kind)}/${f.level}`}>Check {taken > ROUND ? `${ROUND} of them` : taken === 1 ? 'it' : 'them'}</a>
      </p>}
      {list.length === 0
        ? <p className="muted">{f.state === 'starred' && stars === 0
          ? 'Nothing is starred yet. Open any card, here or after a question, and press ☆ on it: it is then listed here, and what is listed can be gone through as questions.'
          : 'Nothing matches.'}</p>
        : <ul className="rows list">
          {list.slice(0, limit).map(i => {
            const me = shown(d, i), st = stands(i)
            return <li key={i}><button onClick={() => setPeek(i)} className={st === 'hidden' ? 'off' : undefined}>
              <span className={`what ${me.kind === GRAMMAR ? 'pattern' : ''}`} lang="ja"><b>{me.form}</b>{me.kind === WORD && me.readings[0] ? <span className="muted"> {me.readings[0]}</span> : null}</span>
              <span className="muted gloss">{me.gloss}</span>
              {/* what it is and how it stands, kept together at the end of the row's first line */}
              <span className="marks">
                {f.kind === ANY && <span className="muted kind">{KIND_NAME[me.kind].toLowerCase()}</span>}
                {!f.level && <span className={`badge n${me.level}`}>{levelName(me.level)}</span>}
                {s.starred(i) && <span className="star on" role="img" aria-label="Starred">★</span>}
                <span className={`dot ${st}`} title={STATE_NAME[st]} role="img" aria-label={STATE_NAME[st]} />
              </span>
            </button></li>
          })}
        </ul>}
      {list.length > limit && <div className="buttons"><button onClick={() => setLimit(n => n + MORE)}>Show more ({(list.length - limit).toLocaleString('en')} left)</button></div>}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} mark />}
    </section>
  )
}
