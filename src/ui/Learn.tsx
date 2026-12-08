import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GRAMMAR, KANJI, WORD } from '../core/queue.ts'
import { status, type Aspect } from '../core/srs.ts'
import type { Result } from '../core/study.ts'
import { shown } from '../data/deck.ts'
import { applyUpdate } from '../pwa/update.ts'
import { choiceSeed, meaningChoices, readingChoices, type Choices } from '../quiz/options.ts'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'
import { CardView } from './CardView.tsx'
import { kindName, levelName, POS_CLASS, wait } from './text.ts'
import { Typed } from './Typed.tsx'
import { useSession } from './useSession.ts'

type Step = { asks: string; choices: Choices }
const DONT_KNOW = -1

/** The stream: one question after another, each the one most worth asking now. */
export function Learn({ s }: { s: Session }) {
  useSession(s)
  const d = s.data
  const [turn, setTurn] = useState(0)
  const [fresh, setFresh] = useState(true)
  const [picked, setPicked] = useState<number[]>([])
  const [result, setResult] = useState<Result>()   // how the answer was judged, once it was
  const [sent, setSent] = useState<number[]>([])    // kanji named as what the word was missed for
  const [saved, setSaved] = useState<string>()
  const [peek, setPeek] = useState<number>()      // a card looked up from the answer

  // fixed for the question: it must not change under the learner when the answer moves the cards
  const q = useMemo(() => {
    const now = Date.now(), ask = s.next(now, { fresh })
    if (!ask) return undefined
    const i = ask.via ?? ask.i, seed = choiceSeed(i, s.study.cards[i]?.n ?? 0, s.meta.seed + turn)
    // a word that is known is asked the hard way, typed; anything newer or shakier by choice
    if (s.settings.typing && d.deck.kind[i] === WORD && status(s.study.cards[i]) === 'known') return { ask, i, typed: true, steps: [] }
    const steps: Step[] = [{ asks: 'What does it mean?', choices: meaningChoices(d, i, seed) }]
    if (d.deck.two[i]) steps.push({ asks: 'How is it read?', choices: readingChoices(d, i, seed) })
    return { ask, i, typed: false, steps }
  }, [turn, fresh, s, d])

  const done = !!result
  const wrote = useCallback((p: Promise<void>) => { p.then(() => { setSaved(undefined); void navigator.storage?.persist?.() }, e => setSaved(String(e))) }, [])
  const judge = useCallback((r: Result) => {
    if (!q || result) return
    setResult(r)
    wrote(s.answer(q.ask, r, Date.now()))
  }, [q, result, s, wrote])
  const pick = useCallback((choice: number) => {
    if (!q || q.typed || picked.length >= q.steps.length) return
    const all = [...picked, choice]
    setPicked(all)
    if (all.length < q.steps.length) return
    const right = all.map((c, j) => c === q.steps[j].choices.answer)
    judge({ meaning: right[0], other: right[1] ?? right[0] })
  }, [q, picked, judge])
  const overrule = useCallback(() => {
    if (!q || !result) return
    const r = { ...result, meaning: true }
    setResult(r)
    wrote(s.amend(q.ask, r))
  }, [q, result, s, wrote])
  const next = useCallback(() => {
    applyUpdate()
    setPicked([]); setResult(undefined); setSent([]); setPeek(undefined); setTurn(t => t + 1)
  }, [])

  // once judged, the way on has the focus, without the page moving to it: the card is read from its top
  const goRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (done) goRef.current?.focus({ preventScroll: true }) }, [done])

  // keys: 1 to 4 choose, 0 is "don't know", Enter goes on
  const live = useRef({ pick, next, done, q, at: picked.length, peek })
  live.current = { pick, next, done, q, at: picked.length, peek }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const { pick, next, done, q, at, peek } = live.current
      if (peek !== undefined) { if (e.key === 'Escape') setPeek(undefined); return }
      const on = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || !q) return
      // Enter goes on, pressed anew (a held key would run through the questions to come); on another button it presses that
      if (done) { if ((e.key === 'Enter' || (e.key === ' ' && !on?.closest?.('input'))) && !e.repeat && !on?.closest?.('button:not(.go), a, select')) { e.preventDefault(); next() } return }
      if (q.typed || on?.closest?.('input, textarea, select')) return
      const n = q.steps[at].choices.options.length
      if (e.key >= '1' && e.key <= '9' && +e.key <= n) { e.preventDefault(); pick(+e.key - 1) }
      else if (e.key === '0' || e.key === '?') { e.preventDefault(); pick(DONT_KNOW) }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const today = s.today(Date.now())
  const foot = (
    <footer className="bar">
      <span>{today.n} today{today.fresh > 0 && `, ${today.fresh} new`}</span>
      <span>{s.learning()} being learned</span>
      <label><input type="checkbox" checked={!fresh} disabled={!!q && picked.length > 0 && !done} onChange={e => { setFresh(!e.target.checked); setPicked([]); setResult(undefined); setSent([]) }} /> No new items for now</label>
    </footer>
  )

  if (!q) return (
    <section className="panel idle">
      <h1>Nothing to ask right now</h1>
      <p className="muted">{fresh
        ? 'Everything you are studying is fresh in memory, and there is nothing new left of the kinds switched on.'
        : 'Everything you have learned is fresh in memory. Come back later, or take on new items.'}</p>
      {!fresh && <button className="go" onClick={() => setFresh(true)}>Learn new items</button>}
      {foot}
    </section>
  )

  const me = shown(d, q.i), isNew = q.ask.kind === 'new'
  const through = q.ask.via !== undefined ? shown(d, q.ask.i).form : undefined
  const twins = me.kind === WORD && d.index.w.f.indexOf(me.form) !== d.index.w.f.lastIndexOf(me.form)
  const right = picked.map((c, j) => c === q.steps[j].choices.answer)
  const two = !!d.deck.two[q.i]
  const allRight = !!result && result.meaning && (result.other || !two)
  const due = done ? s.dueIn(q.i, Date.now()) : undefined
  // after a miss on a word: its kanji that are not being learned already, any of which may be why
  const missed: Aspect[] = result ? [...(!result.meaning ? ['m' as const] : []), ...(two && !result.other ? ['r' as const] : [])] : []
  const suspects = done && !allRight && me.kind === WORD ? (d.deck.parts[q.i] ?? []).filter(k => sent.includes(k) || status(s.study.cards[k]) !== 'learning') : []

  return (
    <section className="panel quiz">
      <div className="meta">
        <span className={`badge n${me.level}`}>{levelName(me.level)}</span>
        <span>{kindName(me.kind)}</span>
        <span className="muted">{isNew ? 'new' : through ? <>review of <span lang="ja">{through}</span></> : 'review'}</span>
      </div>
      {!done && <>
        <div className={`prompt ${me.kind === KANJI ? 'kanji' : me.kind === GRAMMAR ? 'pattern' : [...me.form].length > 5 ? 'long' : ''}`} lang="ja">{me.form}</div>
        {twins && <p className="hint muted">{POS_CLASS[d.index.w.p[me.row]]}</p>}
      </>}
      {/* what was typed stays where it was typed, judged, and the card comes under it */}
      {q.typed && <Typed key={turn} s={s} i={q.i} result={result} onDone={judge} onOverrule={overrule} />}
      {done && <Answer s={s} i={q.i} level={false} open={setPeek} />}
      {q.steps.map((step, j) => j <= picked.length && (
        <div key={j} className={`step ${j < picked.length ? 'past' : ''}`}>
          {!done && <p className="asks">{step.asks}</p>}
          {(!done || !right[j]) && <div className="opts">
            {step.choices.options.map((o, c) => {
              const state = j < picked.length ? (c === step.choices.answer ? 'right' : c === picked[j] ? 'wrong' : 'other') : ''
              return <button key={c} className={`opt ${state}`} disabled={j < picked.length} onClick={() => pick(c)} lang={j === 1 ? 'ja' : undefined}>
                <kbd>{c + 1}</kbd><span>{o}</span>
              </button>
            })}
            {j === picked.length && <button className="opt dunno" onClick={() => pick(DONT_KNOW)}><kbd>0</kbd><span>Don't know</span></button>}
          </div>}
        </div>
      ))}
      {done && (
        <div className="after">
          <div className="says">
          <p className={allRight ? 'verdict good' : 'verdict bad'}>
            {allRight ? 'Right.' : two && result && result.meaning !== result.other ? `Partly: the ${result.meaning ? 'reading' : 'meaning'} was missed.` : 'Not yet.'}
            {due !== undefined && <span className="muted"> {due === 0 || !allRight ? 'It comes back in a few minutes.' : `It comes back in ${wait(due)}.`}</span>}
          </p>
          {suspects.length > 0 && (
            <p className="tripped">
              <span className="muted">Was it a kanji? Tap it to learn it again:</span>
              {suspects.map(k => (
                <button key={k} lang="ja" disabled={sent.includes(k)} aria-label={`${shown(d, k).form}: learn it again`}
                  onClick={() => { setSent(x => [...x, k]); wrote(s.tripped(k, missed, Date.now())) }}>{shown(d, k).form}</button>
              ))}
              {sent.length > 0 && <span className="muted small">It will be asked by itself soon.</span>}
            </p>
          )}
          {saved && <p className="verdict bad">Could not save this answer: {saved}</p>}
          </div>
          <button className="go" ref={goRef} onClick={next}>Next <kbd>⏎</kbd></button>
        </div>
      )}
      {foot}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
    </section>
  )
}
