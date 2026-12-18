import { useEffect, useMemo, useRef, useState } from 'react'
import { AWAY, MOST, SOON, type Counts, type Flip, type Place, type Why } from '../core/pile.ts'
import { GRAMMAR, KANJI, KINDS, WORD, type Kind } from '../core/queue.ts'
import { DAY } from '../core/srs.ts'
import { shown } from '../data/deck.ts'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'
import { CardView } from './CardView.tsx'
import { KIND_NAME, KINDS_NAME, levelName, POS_CLASS } from './text.ts'
import { useSession } from './useSession.ts'

/** Below this many cards the pile is running low, and suggestions are what is offered first. */
const LOW = 10

/** Said on the pile's page when it is come back to: what a batch of suggestions did. */
let told: string | undefined

const count = (n: number, kind: Kind) => `${n.toLocaleString('en')} ${kind === KANJI ? 'kanji' : kind === WORD ? (n === 1 ? 'word' : 'words') : (n === 1 ? 'pattern' : 'patterns')}`
const cards = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'card' : 'cards'}`

/** The flashcard pile: items the learner flips through, apart from what Learn asks. rest: '' the pile itself,
 * 'study' a sitting, 'suggest' a batch of suggestions. */
export function Flashcards({ s, rest }: { s: Session; rest: string }) {
  if (rest === 'study') return <Sitting s={s} />
  if (rest === 'suggest') return <Suggest s={s} />
  return <PileList s={s} />
}

/** What is in the pile, the last put in first; from here a sitting starts, or suggestions are asked for. Any card
 * opens in full, and can be taken out. */
function PileList({ s }: { s: Session }) {
  useSession(s)
  const d = s.data, items = s.pileItems(), ready = items.filter(i => !s.hidden(i)).length
  const [peek, setPeek] = useState<number>()
  const [said] = useState(() => { const t = told; told = undefined; return t })
  const of = KINDS.map(k => [k, items.filter(i => d.deck.kind[i] === k).length] as const).filter(([, n]) => n).map(([k, n]) => count(n, k))
  const low = items.length < LOW
  return (
    <section className="panel flash">
      <h1>Flashcards</h1>
      {said && <p className="verdict good" role="status">{said}</p>}
      <p>{items.length ? <>{cards(items.length)} in your pile: {of.join(', ')}.</> : 'Your pile is empty.'}</p>
      <p className="muted small">
        A card shows a kanji, word or pattern alone. Flip it to see it in full, then keep it in the pile, see it again
        soon, or take it out once you know it. Put any item in from its card (+ Flashcards, or F after a question), or
        take a batch of suggestions. The pile is kept apart from Learn: nothing done here changes what Learn asks.
      </p>
      <div className="buttons">
        {ready > 0 && <a className="button go" href="#flashcards/study">Start</a>}
        <a className={`button ${low ? 'go' : ''}`} href="#flashcards/suggest">Suggest cards</a>
      </div>
      {low && items.length > 0 && <p className="muted small">Your pile is running low: a batch of suggestions brings in what Learn would teach next, what lies near your level, and what Learn finds hard for you.</p>}
      {items.length > ready && <p className="muted small">{cards(items.length - ready)} {items.length - ready === 1 ? 'is' : 'are'} of items you hid, and {items.length - ready === 1 ? 'is' : 'are'} not shown.</p>}
      {items.length > 0 && <>
        <h2>In the pile</h2>
        <ul className="rows list pilelist">
          {items.map(i => {
            const me = shown(d, i)
            return <li key={i} data-item={d.id[i]}>
              <button onClick={() => setPeek(i)} className={s.hidden(i) ? 'off' : undefined}>
                <span className={`what ${me.kind === GRAMMAR ? 'pattern' : ''}`} lang="ja"><b>{me.form}</b>{me.kind === WORD && me.readings[0] ? <span className="muted"> {me.readings[0]}</span> : null}</span>
                <span className="muted gloss">{me.gloss}</span>
                <span className="marks">
                  <span className="muted kind">{KIND_NAME[me.kind].toLowerCase()}</span>
                  <span className={`badge n${me.level}`}>{levelName(me.level)}</span>
                </span>
              </button>
              <button className="out" aria-label={`Take ${me.form} out of the pile`} title="Take it out of the pile"
                onClick={() => void s.toPile([i], false, Date.now())}>✕</button>
            </li>
          })}
        </ul>
      </>}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
    </section>
  )
}

/** One sitting: passes through the pile, each a new one when asked for. */
function Sitting({ s }: { s: Session }) {
  const [n, setN] = useState(0)
  return <Pass key={n} s={s} again={() => setN(x => x + 1)} />
}

/** One pass through the pile, in the order of the sitting (core/pile.ts, order). Each card shows the item alone;
 * flipped, it is shown in full, and is kept, sent to be seen again a few cards on, or taken out as known. Each
 * is written as it is done, so a pass can be left at any point. The last card taken out can be put back. */
function Pass({ s, again }: { s: Session; again: () => void }) {
  useSession(s)
  const d = s.data
  const [queue, setQueue] = useState(() => s.sitting())
  const [up, setUp] = useState(false)                     // the card is flipped
  const [tally, setTally] = useState({ kept: 0, out: 0, soon: [] as number[] })
  const [undo, setUndo] = useState<{ i: number; was: Place | undefined }>()
  const [peek, setPeek] = useState<number>()
  const [failed, setFailed] = useState<string>()
  const i = queue[0] as number | undefined
  const wrote = (p: Promise<unknown>) => { p.then(() => setFailed(undefined), e => setFailed(String(e))) }

  const turn = () => { if (i !== undefined) setUp(true) }
  const done = (how: Flip) => {
    if (i === undefined || !up) return
    const rest = queue.slice(1)
    if (how === 'soon') {
      setQueue([...rest.slice(0, SOON), i, ...rest.slice(SOON)])
      setTally(t => t.soon.includes(i) ? t : { ...t, soon: [...t.soon, i] })
    } else {
      setQueue(rest)
      setTally(t => how === 'out' ? { ...t, out: t.out + 1 } : { ...t, kept: t.kept + 1 })
    }
    setUndo(how === 'out' ? { i, was: s.pile[d.id[i]] } : undefined)
    wrote(s.flipped(i, how, Date.now()))
    setUp(false); setPeek(undefined)
  }
  const putBack = () => {
    if (!undo) return
    setQueue(q => [undo.i, ...q]); setTally(t => ({ ...t, out: t.out - 1 })); setUp(false)
    wrote(s.putBack(undo.i, undo.was))
    setUndo(undefined)
  }

  // flipped, Keep has the focus, as Next does after a question
  const keepRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (up) keepRef.current?.focus({ preventScroll: true }) }, [up])

  // keys: Enter or Space flips the card, and then keeps it; A sees it again soon, R takes it out, S stars it;
  // U puts back the card last taken out
  const live = useRef({ turn, done, putBack, up, i, peek, undo })
  live.current = { turn, done, putBack, up, i, peek, undo }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const { turn, done, putBack, up, i, peek, undo } = live.current
      const at = e.target as HTMLElement | null
      if (peek !== undefined || e.metaKey || e.ctrlKey || e.altKey || e.repeat || at?.closest?.('input, textarea, select')) return
      const key = e.key.toLowerCase()
      if (key === 'u' && undo) { e.preventDefault(); putBack(); return }
      if (i === undefined) return
      if ((e.key === 'Enter' || e.key === ' ') && !at?.closest?.('button:not(.go):not(.front), a')) { e.preventDefault(); if (up) done('keep'); else turn() }
      else if (up && key === 'a') { e.preventDefault(); done('soon') }
      else if (up && key === 'r') { e.preventDefault(); done('out') }
      else if (up && key === 's') { e.preventDefault(); void s.star([i], !s.starred(i), Date.now()) }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [s])

  const nudge = undo && (
    <p className="nudge small" role="status">
      Took <span lang="ja">{shown(d, undo.i).form}</span> out of the pile. <button className="link" onClick={putBack}>Put it back</button> <kbd>U</kbd>
    </p>
  )

  if (i === undefined) {
    const left = s.sitting().length, seen = tally.kept + tally.out
    return (
      <section className="panel idle checked flash">
        <h1>{seen ? 'Through the pile' : 'Nothing to flip'}</h1>
        {seen > 0 && <p>{tally.kept} kept, {tally.out} taken out{tally.soon.length > 0 && `; ${tally.soon.length} seen again soon`}.</p>}
        {left === 0 && <p className="muted">Your pile is empty. Take a batch of suggestions, or put items in from their cards (+ Flashcards).</p>}
        <div className="buttons">
          {left > 0 && <button className="go" autoFocus onClick={again}>Go again</button>}
          <a className={`button ${left ? '' : 'go'}`} href="#flashcards/suggest">Suggest cards</a>
          <a className="button" href="#flashcards">Back to the pile</a>
        </div>
        {nudge}
        {failed && <p className="verdict bad">Could not save: {failed}</p>}
      </section>
    )
  }

  const me = shown(d, i)
  const twins = me.kind === WORD && d.index.w.f.indexOf(me.form) !== d.index.w.f.lastIndexOf(me.form)
  return (
    <section className="panel quiz flash">
      <div className="meta"><span>Flashcard</span></div>
      {!up ? (
        <button className="front" onClick={turn}>
          <span className={`prompt ${me.kind === KANJI ? 'kanji' : me.kind === GRAMMAR ? 'pattern' : [...me.form].length > 5 ? 'long' : ''}`} lang="ja">{me.form}</span>
          {twins && <span className="hint muted">{POS_CLASS[d.index.w.p[me.row]]}</span>}
          <span className="muted small turn">Tap to flip it <kbd>⏎</kbd></span>
        </button>
      ) : <Answer s={s} i={i} open={setPeek} pile={false} />}
      {up && (
        <div className="after">
          <div className="says"><p className="muted">Keep it in your pile, or take it out if you know it.</p></div>
          <div className="grades" role="group" aria-label="What to do with this card">
            <button onClick={() => done('out')} title="You know it: take it out of the pile"><span className="name">Remove <kbd>R</kbd></span><span className="when">I know it</span></button>
            <button onClick={() => done('soon')} title={`Show it again after ${SOON} more cards`}><span className="name">Again soon <kbd>A</kbd></span><span className="when">in a few cards</span></button>
            <button className="go" ref={keepRef} onClick={() => done('keep')} title="Keep it in the pile, for the next pass"><span className="name">Keep <kbd>⏎</kbd></span><span className="when">next pass</span></button>
          </div>
        </div>
      )}
      {failed && <p className="verdict bad">Could not save: {failed}</p>}
      <footer className="bar">
        <span>{queue.length} left</span>
        <span>{tally.kept} kept, {tally.out} taken out</span>
        <a href="#flashcards">Stop</a>
      </footer>
      {nudge}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
    </section>
  )
}

/** Where a suggestion comes from, as said beside it. */
const FROM: Record<Why, string> = { next: 'next to learn', near: 'near your level', trouble: 'being learned' }
const months = Math.round(AWAY / DAY / 30)

/** How many of a kind a batch has: typed, or stepped by the arrows. What is typed counts once it is a whole number;
 * more than MOST is MOST. */
function Count({ kind, value, set }: { kind: Kind; value: number; set: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return (
    <label className="count">
      <span>{KINDS_NAME[kind]}</span>
      <input type="number" inputMode="numeric" min={0} max={MOST} step={1} value={draft}
        onChange={e => {
          setDraft(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value.trim() !== '' && Number.isInteger(n) && n >= 0) set(Math.min(MOST, n))
        }}
        onBlur={() => setDraft(String(value))} />
    </label>
  )
}

/** A batch of suggestions (core/pile.ts, suggest): as many kanji, words and grammar patterns as the learner sets
 * here, kept as their own setting, apart from Learn's. All are checked: what is too easy is unchecked, then the rest
 * put in the pile. Each shows the item alone, its meaning a tap away, so that it is judged before the answer is
 * seen. What is left unchecked is not suggested again for some months. A count changed draws the batch again;
 * what was unchecked stays so. */
function Suggest({ s }: { s: Session }) {
  useSession(s)
  const d = s.data, counts = s.settings.batch
  const [at] = useState(() => Date.now())
  const list = useMemo(() => s.suggest(at, counts), [s, at, counts])
  const [left, setLeft] = useState<number[]>([])          // unchecked
  const [open, setOpen] = useState<number[]>([])          // their meanings shown
  const [failed, setFailed] = useState<string>()
  const [busy, setBusy] = useState(false)
  const yes = list.filter(x => !left.includes(x.i)).map(x => x.i), no = list.filter(x => left.includes(x.i)).map(x => x.i)
  const setCount = (k: Kind, n: number) => { const batch = [...counts] as Counts; batch[k] = n; void s.set({ batch }) }
  const add = async () => {
    setBusy(true)
    try {
      const now = Date.now()
      await s.toPile(yes, true, now)
      if (no.length) await s.toPile(no, false, now)
      told = `${yes.length ? `${cards(yes.length)} put in your pile.` : 'Nothing put in your pile.'}${no.length ? ` The ${no.length} left out will not be suggested again for ${months} months.` : ''}`
      location.hash = '#flashcards'
    } catch (e) { setFailed(String(e)); setBusy(false) }
  }

  return (
    <section className="panel flash suggest">
      <h1>Suggested cards</h1>
      <div className="counts" role="group" aria-label="How many of each kind to suggest">
        {KINDS.map(k => <Count key={k} kind={k} value={counts[k]} set={n => setCount(k, n)} />)}
      </div>
      <p className="muted small">
        Of each kind, about half are what Learn would teach you next, a quarter what lies just below your level, and a
        quarter what Learn finds hard for you. Uncheck what is too easy: it will not be suggested again for {months} months.
        Tap an item to see what it means.
      </p>
      {counts.every(n => !n) && <p className="muted">Set how many of each kind to suggest.</p>}
      {KINDS.map(k => {
        const some = list.filter(x => d.deck.kind[x.i] === k)
        return counts[k] > 0 && <div key={k} className="kind">
          <h2>{KINDS_NAME[k]} · {some.length}</h2>
          {some.length < counts[k] && <p className="muted small">{some.length ? `Only ${some.length}` : 'None'} to suggest: the rest are in your pile, or were left out in the last {months} months.</p>}
          <ul className="rows list proposals">
            {some.map(({ i, why, missed }) => {
              const me = shown(d, i), on = !left.includes(i), seen = open.includes(i)
              return <li key={i} className={on ? undefined : 'off'} data-item={d.id[i]}>
                <input type="checkbox" checked={on} aria-label={`Put ${me.form} in the pile`}
                  onChange={() => setLeft(l => on ? [...l, i] : l.filter(x => x !== i))} />
                <button aria-expanded={seen} onClick={() => setOpen(o => seen ? o.filter(x => x !== i) : [...o, i])}>
                  <span className={`what ${me.kind === GRAMMAR ? 'pattern' : ''}`} lang="ja"><b>{me.form}</b>{seen && me.kind === WORD && me.readings[0] ? <span className="muted"> {me.readings[0]}</span> : null}</span>
                  <span className="muted gloss">{seen ? me.gloss : ''}</span>
                  <span className="marks">
                    <span className="muted kind why">{missed ? `missed ${missed} times` : FROM[why]}</span>
                    <span className={`badge n${me.level}`}>{levelName(me.level)}</span>
                  </span>
                </button>
              </li>
            })}
          </ul>
        </div>
      })}
      {failed && <p className="verdict bad">Could not save: {failed}</p>}
      <div className="after">
        <div className="says"><p className="muted small">{yes.length} of {list.length} checked</p></div>
        <a className="button" href="#flashcards">Cancel</a>
        <button className="go" disabled={busy || !list.length} onClick={() => void add()}>{yes.length ? `Put ${cards(yes.length)} in the pile` : list.length ? 'Leave them all out' : 'Nothing to put in'}</button>
      </div>
    </section>
  )
}
