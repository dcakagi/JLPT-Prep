import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { KANJI, WORD, type Ask } from '../core/queue.ts'
import { shown } from '../data/deck.ts'
import { applyUpdate } from '../pwa/update.ts'
import { choiceSeed, meaningChoices, readingChoices, type Choices } from '../quiz/options.ts'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'
import { CardView } from './CardView.tsx'
import { kindName, levelName, POS_CLASS, wait } from './text.ts'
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
  const [saved, setSaved] = useState<string>()
  const [peek, setPeek] = useState<number>()      // a card looked up from the answer

  // fixed for the question: it must not change under the learner when the answer moves the cards
  const q = useMemo(() => {
    const now = Date.now(), ask = s.next(now, { fresh })
    if (!ask) return undefined
    const i = ask.via ?? ask.i, seed = choiceSeed(i, s.study.cards[i]?.n ?? 0, s.meta.seed + turn)
    const steps: Step[] = [{ asks: 'What does it mean?', choices: meaningChoices(d, i, seed) }]
    if (d.deck.two[i]) steps.push({ asks: 'How is it read?', choices: readingChoices(d, i, seed) })
    return { ask, i, steps }
  }, [turn, fresh, s, d])

  const done = !!q && picked.length === q.steps.length
  const pick = useCallback((choice: number) => {
    if (!q || picked.length >= q.steps.length) return
    const all = [...picked, choice]
    setPicked(all)
    if (all.length < q.steps.length) return
    const right = all.map((c, j) => c === q.steps[j].choices.answer)
    s.answer(q.ask, { meaning: right[0], other: right[1] ?? right[0] }, Date.now())
      .then(() => { setSaved(undefined); void navigator.storage?.persist?.() }, e => setSaved(String(e)))
  }, [q, picked, s])
  const next = useCallback(() => {
    applyUpdate()
    setPicked([]); setPeek(undefined); setTurn(t => t + 1)
  }, [])

  // keys: 1 to 4 choose, 0 is "don't know", Enter goes on
  const live = useRef({ pick, next, done, q, at: picked.length, peek })
  live.current = { pick, next, done, q, at: picked.length, peek }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const { pick, next, done, q, at, peek } = live.current
      if (peek !== undefined) { if (e.key === 'Escape') setPeek(undefined); return }
      if (e.metaKey || e.ctrlKey || e.altKey || !q || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      if (done) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); next() } return }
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
      <label><input type="checkbox" checked={!fresh} disabled={!!q && picked.length > 0 && !done} onChange={e => { setFresh(!e.target.checked); setPicked([]) }} /> No new items for now</label>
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
  const allRight = done && right.every(Boolean)
  const due = done ? s.dueIn(q.i, Date.now()) : undefined

  return (
    <section className="panel quiz">
      <div className="meta">
        <span className={`badge n${me.level}`}>{levelName(me.level)}</span>
        <span>{kindName(me.kind)}</span>
        <span className="muted">{isNew ? 'new' : through ? <>review of <span lang="ja">{through}</span></> : 'review'}</span>
      </div>
      {!done && <>
        <div className={`prompt ${me.kind === KANJI ? 'kanji' : [...me.form].length > 5 ? 'long' : ''}`} lang="ja">{me.form}</div>
        {twins && <p className="hint muted">{POS_CLASS[d.index.w.p[me.row]]}</p>}
      </>}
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
          <p className={allRight ? 'verdict good' : 'verdict bad'}>
            {allRight ? 'Right.' : right.some(Boolean) ? `Partly: the ${right[0] ? 'reading' : 'meaning'} was missed.` : 'Not yet.'}
            {due !== undefined && <span className="muted"> {due === 0 || !allRight ? 'It comes back in a few minutes.' : `It comes back in ${wait(due)}.`}</span>}
          </p>
          {saved && <p className="verdict bad">Could not save this answer: {saved}</p>}
          <button className="go" autoFocus onClick={next}>Next <kbd>⏎</kbd></button>
        </div>
      )}
      {foot}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
    </section>
  )
}
