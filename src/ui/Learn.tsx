import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SCALE } from '../core/placement.ts'
import { GRAMMAR, hash, KANJI, WORD, type Ask, type Kind } from '../core/queue.ts'
import { status, type Aspect, type Grade } from '../core/srs.ts'
import type { Result } from '../core/study.ts'
import { rowOf, shown } from '../data/deck.ts'
import { detail } from '../data/load.ts'
import { KEYS, type GrammarDetail, type Sentence } from '../data/types.ts'
import { applyUpdate } from '../pwa/update.ts'
import { cloze } from '../quiz/cloze.ts'
import { choiceSeed, meaningChoices, readingChoices, type Choices } from '../quiz/options.ts'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'
import { CardView } from './CardView.tsx'
import { Furigana } from './Furigana.tsx'
import { kindName, KINDS_NAME, levelName, POS_CLASS, wait } from './text.ts'
import { Typed } from './Typed.tsx'
import { useSession } from './useSession.ts'

/** One of the questions an item is asked by: of its meaning (m), or of what else there is to know (r). ja: the
 * choices are Japanese. blank: for a pattern asked by its use, the sentence it is to be put back into. */
type Step = { of: Aspect; asks: string; choices: Choices; ja?: boolean; blank?: Sentence }
const DONT_KNOW = -1

/** How well a right answer was known, said once the card is seen: each a button, easy the one Enter presses. key:
 * the key that presses it; means: what it says, of a question by choices and of one typed. */
const GRADES: { g: Grade; name: string; key: string; means: string; typed?: string }[] = [
  { g: 'hard', name: 'Hard', key: 'H', means: 'Guessed it: learn it again, as if missed' },
  { g: 'medium', name: 'Medium', key: 'M', means: 'Knew it only from the choices: ask it again sooner', typed: 'Unsure of it: ask it again sooner' },
  { g: 'easy', name: 'Easy', key: '⏎', means: 'Knew it' },
]
const BY_KEY: Record<string, Grade> = { h: 'hard', m: 'medium', e: 'easy' }

/** A sentence a pattern is asked with: the pattern left out until it is chosen, then put back and marked. The
 * translation gives much of the answer away, so it is shown only when asked for, or once all is answered (tell). */
function Blank({ s, ex, filled, tell }: { s: Session; ex: Sentence; filled: boolean; tell: boolean }) {
  const [all, setAll] = useState(false), [told, setTold] = useState(false)
  const [ja, en, , ...marks] = ex
  return (
    <div className="blank">
      <button className="ja" onClick={() => setAll(a => !a)} aria-pressed={all} title={all ? 'Show furigana only where needed' : 'Show all furigana'}>
        <Furigana text={ja} known={s.reads} all={all} marks={marks.filter(m => m !== undefined)} blank={!filled} />
      </button>
      {told || tell ? <p className="en muted">{en}</p> : <button className="link" onClick={() => setTold(true)}>Show the translation</button>}
    </div>
  )
}

/** How many items a round asks: of a check, or of what is starred. */
export const ROUND = 20

/** A round of questions on chosen items, in place of the stream. n: which round it is; list: its items, fixed
 * when it starts.
 * check: they are a sample of what is taken as known of a kind and level, asked to see whether it is; was: the
 * level as it was put before. Each is asked as anything is asked for the first time, so what is missed becomes a
 * card and the level learns from every answer.
 * starred: they are items the learner starred, of a kind (or any) and a level (or 0, any). Their answers move
 * their cards as any answer does, but not the level: the learner chose them. seen: what the rounds of this
 * sitting have had, this one too. */
type Run = { n: number; list: number[]; check?: { kind: Kind; level: number; was: number }; starred?: { kind?: Kind; level: number; seen: number[] } }

/** A check of a kind and level, and after it another if asked for: each a round of its own. */
export function Check({ s, kind, level }: { s: Session; kind: Kind; level: number }) {
  const make = (n: number): Run => ({ n, list: s.sample(kind, level, ROUND), check: { kind, level, was: s.study.fits[kind].mu } })
  const [run, setRun] = useState(() => make(0))
  return <Learn key={run.n} s={s} run={run} again={() => setRun(make(run.n + 1))} />
}

/** What the learner starred, as questions: a round of those least likely to be known now, and after it another
 * if asked for, of what the rounds before did not have; once all of it has been asked, from the start again. */
export function Starred({ s, kind, level }: { s: Session; kind?: Kind; level: number }) {
  const make = (n: number, seen: number[]): Run => {
    const all = s.starredIn(kind, level).filter(i => !s.hidden(i)), left = all.filter(i => !seen.includes(i))
    const list = s.weakest(left.length ? left : all, ROUND, Date.now())
    return { n, list, starred: { kind, level, seen: left.length ? [...seen, ...list] : list } }
  }
  const [run, setRun] = useState(() => make(0, []))
  return <Learn key={run.n} s={s} run={run} again={() => setRun(make(run.n + 1, run.starred?.seen ?? []))} />
}

/** The stream: one question after another, each the one most worth asking now.
 * run: instead of the stream, a round of questions on chosen items; at its end it says how it went. again: starts
 * another. */
export function Learn({ s, run, again }: { s: Session; run?: Run; again?: () => void }) {
  useSession(s)
  const d = s.data
  const check = run?.check
  const [tally, setTally] = useState<boolean[]>([])
  const [turn, setTurn] = useState(0)
  const [fresh, setFresh] = useState(true)
  const [picked, setPicked] = useState<number[]>([])
  const [result, setResult] = useState<Result>()   // how the answer was judged, once it was
  const [sent, setSent] = useState<number[]>([])    // kanji named as what the word was missed for
  const [saved, setSaved] = useState<string>()
  const [peek, setPeek] = useState<number>()      // a card looked up from the answer

  // fixed for the question: it must not change under the learner when the answer moves the cards
  const q = useMemo(() => {
    // in a round: the next of its items, by itself. One that has a card as a review, one that has none as new: of a
    // check all are new, but for one that has got a card since (a kanji named as what a word was missed for)
    const item = run?.list[turn]
    const ask: Ask | undefined = run ? (item === undefined ? undefined : { i: item, kind: s.study.cards[item] ? 'review' : 'new', own: !!run.starred }) : s.next(Date.now(), { fresh })
    if (!ask) return undefined
    const i = ask.via ?? ask.i, n = s.study.cards[i]?.n ?? 0, seed = choiceSeed(i, n, s.meta.seed + turn)
    // a word that is known is asked the hard way, typed; anything newer or shakier by choice
    const typed = s.settings.typing && d.deck.kind[i] === WORD && status(s.study.cards[i]) === 'known'
    return { ask, i, n, seed, typed, byUse: d.deck.kind[i] === GRAMMAR && !!d.deck.two[i] }
  }, [turn, fresh, s, d, run])

  // a pattern asked by its use needs its sentences, which are read when its turn comes: nothing until they are
  // here (undefined), and no such question if they cannot be read (null)
  const [read, setRead] = useState<{ q: typeof q; more: GrammarDetail | null }>()
  useEffect(() => {
    if (!q?.byUse) return
    let live = true
    detail('g', rowOf(d, q.i)).then(more => { if (live) setRead({ q, more }) }, () => { if (live) setRead({ q, more: null }) })
    return () => { live = false }
  }, [q, d])
  const more = !q?.byUse ? null : read?.q === q ? read.more : undefined

  // the questions: fixed with the item, so a sentence flagged after the answer does not change what was asked
  const steps = useMemo((): Step[] | undefined => {
    if (!q || q.typed) return []
    if (more === undefined) return undefined
    const meaning: Step = { of: 'm', asks: 'What does it mean?', choices: meaningChoices(d, q.i, q.seed) }
    if (d.deck.kind[q.i] === GRAMMAR) {
      // the blank first: the pattern itself, shown for its meaning, would fill it
      const c = more ? cloze(d, q.i, more, q.n + Math.floor(hash(q.i, s.meta.seed) * 97), q.seed, s.flagsOf(q.i)) : undefined
      return c ? [{ of: 'r', asks: 'What goes in the blank?', choices: c.choices, ja: true, blank: c.ex }, meaning] : [meaning]
    }
    return d.deck.two[q.i] ? [meaning, { of: 'r', asks: 'How is it read?', choices: readingChoices(d, q.i, q.seed), ja: true }] : [meaning]
  }, [q, more, d, s])

  const done = !!result
  const wrote = useCallback((p: Promise<void>) => { p.then(() => { setSaved(undefined); void navigator.storage?.persist?.() }, e => setSaved(String(e))) }, [])
  const judge = useCallback((r: Result) => {
    if (!q || result) return
    setResult(r)
    if (run) setTally(all => [...all, r.meaning && (r.other || !d.deck.two[q.i])])
    wrote(s.answer(q.ask, r, Date.now()))
  }, [q, result, s, d, run, wrote])
  const pick = useCallback((choice: number) => {
    if (!q || !steps || picked.length >= steps.length) return
    const all = [...picked, choice]
    setPicked(all)
    if (all.length < steps.length) return
    const right = (of: Aspect) => { const j = steps.findIndex(step => step.of === of); return j < 0 ? undefined : all[j] === steps[j].choices.answer }
    const meaning = !!right('m')
    // where the other memory could not be asked (no sentence to ask a pattern with), it goes by the meaning
    judge({ meaning, other: right('r') ?? meaning })
  }, [q, steps, picked, judge])
  const overrule = useCallback(() => {
    if (!q || !result) return
    const r = { ...result, meaning: true }
    setResult(r)
    wrote(s.amend(q.ask, r))
  }, [q, result, s, wrote])
  // on to the next question; after a right answer, graded: easy is the answer as it was judged, the others judge
  // it anew. A new version of the app is taken up between questions, once that is written
  const next = useCallback((grade?: Grade) => {
    const anew = grade && grade !== 'easy' && q && result ? s.amend(q.ask, { ...result, grade }) : undefined
    if (anew) {
      wrote(anew)
      if (run && grade === 'hard') setTally(all => [...all.slice(0, -1), false])
      anew.then(applyUpdate, () => {})
    } else applyUpdate()
    setPicked([]); setResult(undefined); setSent([]); setPeek(undefined); setTurn(t => t + 1)
  }, [q, result, s, run, wrote])

  // once judged, the way on has the focus, without the page moving to it: the card is read from its top
  const goRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (done) goRef.current?.focus({ preventScroll: true }) }, [done])

  // how the answer was judged: all right, and so to be graded
  const two = !!q && !!d.deck.two[q.i]
  const allRight = !!result && result.meaning && (result.other || !two)

  // keys: 1 to 4 choose, 0 is "don't know", Enter goes on; once answered, S stars the item or takes its star off,
  // F puts it in the flashcard pile or takes it out, and a right answer is graded by H (hard) and M (medium), or E
  // or Enter (easy)
  const live = useRef({ pick, next, done, q, steps, at: picked.length, peek, allRight })
  live.current = { pick, next, done, q, steps, at: picked.length, peek, allRight }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const { pick, next, done, q, steps, at, peek, allRight } = live.current
      if (peek !== undefined) { if (e.key === 'Escape') setPeek(undefined); return }
      const on = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || !q) return
      // Enter goes on, pressed anew (a held key would run through the questions to come); on another button it presses that
      if (done) {
        if (on?.closest?.('textarea')) return
        if ((e.key === 'Enter' || (e.key === ' ' && !on?.closest?.('input'))) && !e.repeat && !on?.closest?.('button:not(.go), a, select')) { e.preventDefault(); next() }
        else if (e.key.toLowerCase() === 's' && !e.repeat && !on?.closest?.('input, select')) { e.preventDefault(); void s.star([q.i], !s.starred(q.i), Date.now()) }
        else if (e.key.toLowerCase() === 'f' && !e.repeat && !on?.closest?.('input, select')) { e.preventDefault(); void s.toPile([q.i], !s.inPile(q.i), Date.now()) }
        else if (allRight && BY_KEY[e.key.toLowerCase()] && !e.repeat && !on?.closest?.('input, select')) { e.preventDefault(); next(BY_KEY[e.key.toLowerCase()]) }
        return
      }
      if (q.typed || !steps?.[at] || on?.closest?.('input, textarea, select')) return
      const n = steps[at].choices.options.length
      if (e.key >= '1' && e.key <= '9' && +e.key <= n) { e.preventDefault(); pick(+e.key - 1) }
      else if (e.key === '0' || e.key === '?') { e.preventDefault(); pick(DONT_KNOW) }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const today = s.today(Date.now())
  // what a round is of, in words: "N4 words"; "starred N1 grammar", "starred items"
  const of = check ?? run?.starred
  const what = !of ? '' : `${run?.starred ? 'starred ' : ''}${of.level ? `${levelName(of.level)} ` : ''}${of.kind === undefined ? 'items' : KINDS_NAME[of.kind].toLowerCase()}`
  const foot = run ? (
    <footer className="bar">
      <span>{check ? `Checking ${what}` : 'Starred'}: {Math.min(turn + 1, run.list.length)} of {run.list.length}</span>
      <span>{tally.filter(Boolean).length} right</span>
      <a href="#learn">Stop</a>
    </footer>
  ) : (
    <footer className="bar">
      <span>{today.n} today{today.fresh > 0 && `, ${today.fresh} new`}</span>
      <span>{s.learning()} being learned</span>
      <label><input type="checkbox" checked={!fresh} disabled={!!q && picked.length > 0 && !done} onChange={e => { setFresh(!e.target.checked); setPicked([]); setResult(undefined); setSent([]) }} /> No new items for now</label>
    </footer>
  )

  // between questions, when progress has long gone without a backup: a reminder, which can be put off
  const overdue = !run && (!q || done) ? s.backupDue(Date.now()) : undefined
  const nudge = overdue !== undefined && (
    <p className="nudge small" role="status">
      Your progress is kept in this browser only, and {s.meta.backup ? `was last backed up ${overdue} days ago` : 'has never been backed up'}.{' '}
      <a href="#settings">Export a backup</a> · <button className="link" onClick={() => void s.setMeta({ nudged: Date.now() })}>Later</button>
    </p>
  )

  if (run && check && !q) {
    const n = run.list.length, right = tally.filter(Boolean).length, missed = run.list.filter((_, j) => tally[j] === false)
    const count = d.from[check.kind + 1] - d.from[check.kind]
    const below = (mu: number) => Math.max(0, Math.min(count, Math.round(mu / SCALE * count)))
    const was = below(check.was), is = below(s.study.fits[check.kind].mu)
    const left = s.sample(check.kind, check.level, ROUND).length
    return (
      <section className="panel idle checked">
        <h1>{n ? `${right} of ${n} right` : 'Nothing to check'}</h1>
        {n === 0 ? <p className="muted">No {what} are taken as known without having been asked.</p>
          : missed.length === 0 ? <p>You knew every one of the {n} {what} asked, out of those taken as known. What the app takes as known at this level looks right.</p>
          : <>
            <p>
              {missed.length === 1 ? 'The one missed is' : `The ${missed.length} missed are`} being learned now, and will be asked again in a few minutes.
              {is !== was && <> The app takes {is < was ? 'less' : 'more'} as known for it: your level in {KINDS_NAME[check.kind].toLowerCase()} is now put at about {is.toLocaleString('en')} of {count.toLocaleString('en')}, from {was.toLocaleString('en')}.</>}
            </p>
            {missed.length * 4 >= n && <p className="muted">That is a lot for a level taken as known. Check more of it, or choose an easier starting level in <a href="#settings">Settings</a>.</p>}
            <ul className="rows">
              {missed.map(i => { const me = shown(d, i); return <li key={i}><button onClick={() => setPeek(i)}><span className="what" lang="ja"><b>{me.form}</b></span><span className="muted">{me.gloss}</span></button></li> })}
            </ul>
          </>}
        <div className="buttons">
          {left > 0 && again && <button className="go" onClick={again}>Check {left} more</button>}
          <a className="button" href="#learn">Back to learning</a>
          <a className="button" href={`#browse/${KEYS[check.kind]}/${check.level}`}>Browse {what}</a>
        </div>
        {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
      </section>
    )
  }

  if (run?.starred && !q) {
    const n = run.list.length, right = tally.filter(Boolean).length, missed = run.list.filter((_, j) => tally[j] === false)
    // what is starred now, and of it what the rounds of this sitting have not had
    const all = s.starredIn(run.starred.kind, run.starred.level).filter(i => !s.hidden(i)), seen = run.starred.seen
    const left = all.filter(i => !seen.includes(i)).length
    return (
      <section className="panel idle checked">
        <h1>{n ? `${right} of ${n} right` : 'Nothing starred to ask'}</h1>
        {n === 0 ? <p className="muted">There are no {what}. Open any card, under Browse or after a question, and press ☆ on it: what is starred can then be gone through here.</p>
          : missed.length === 0 ? <p>You knew {n === 1 ? 'the one' : n === 2 ? 'both' : `all ${n}`} of the {what} asked.</p>
          : <>
            <p>{missed.length === 1 ? 'The one missed' : `The ${missed.length} missed`} will be asked again in a few minutes, among the questions of the day.</p>
            <ul className="rows">
              {missed.map(i => { const me = shown(d, i); return <li key={i}><button onClick={() => setPeek(i)}><span className="what" lang="ja"><b>{me.form}</b></span><span className="muted">{me.gloss}</span></button></li> })}
            </ul>
          </>}
        <div className="buttons">
          {all.length > 0 && again && <button className="go" onClick={again}>{left > 0 ? `Go through ${Math.min(left, ROUND)} more` : all.length === 1 ? 'Ask it again' : 'Go through them again'}</button>}
          <a className="button" href="#learn">Back to learning</a>
          <a className="button" href={`#browse/${run.starred.kind === undefined ? 'a' : KEYS[run.starred.kind]}/${run.starred.level}/starred`}>Browse what is starred</a>
        </div>
        {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} mark />}
      </section>
    )
  }

  if (!q) return (
    <section className="panel idle">
      <h1>Nothing to ask right now</h1>
      <p className="muted">{fresh
        ? 'Everything you are studying is fresh in memory, and there is nothing new left of the kinds switched on.'
        : 'Everything you have learned is fresh in memory. Come back later, or take on new items.'}</p>
      {!fresh && <button className="go" onClick={() => setFresh(true)}>Learn new items</button>}
      {foot}
      {nudge}
    </section>
  )

  const me = shown(d, q.i), isNew = q.ask.kind === 'new'
  const through = q.ask.via !== undefined ? shown(d, q.ask.i).form : undefined
  const twins = me.kind === WORD && d.index.w.f.indexOf(me.form) !== d.index.w.f.lastIndexOf(me.form)
  const right = picked.map((c, j) => c === steps?.[j].choices.answer)
  const byUse = !!steps?.[0]?.blank
  const prompt = <>
    <div className={`prompt ${me.kind === KANJI ? 'kanji' : me.kind === GRAMMAR ? 'pattern' : [...me.form].length > 5 ? 'long' : ''}`} lang="ja">{me.form}</div>
    {twins && <p className="hint muted">{POS_CLASS[d.index.w.p[me.row]]}</p>}
  </>
  const now = Date.now(), due = done ? s.dueIn(q.i, now) : undefined
  // when the item would come back, by each grade: "a few minutes", "2 hours", "7 months"
  const back = (g: Grade) => { const d = s.dueIf(q.ask, g, now) ?? 0; return wait(d).replace(/^about /, '') }
  // after a miss on a word: its kanji that are not being learned already, any of which may be why
  const missed: Aspect[] = result ? [...(!result.meaning ? ['m' as const] : []), ...(two && !result.other ? ['r' as const] : [])] : []
  const suspects = done && !allRight && me.kind === WORD ? (d.deck.parts[q.i] ?? []).filter(k => sent.includes(k) || status(s.study.cards[k]) !== 'learning') : []

  return (
    <section className="panel quiz">
      <div className="meta">
        <span className={`badge n${me.level}`}>{levelName(me.level)}</span>
        <span>{kindName(me.kind)}</span>
        <span className="muted">{check ? 'check' : run ? 'starred' : isNew ? 'new' : through ? <>review of <span lang="ja">{through}</span></> : 'review'}</span>
      </div>
      {/* a pattern asked by its use is not shown until its blank is filled */}
      {!done && steps && !byUse && prompt}
      {/* what was typed stays where it was typed, judged, and the card comes under it */}
      {q.typed && <Typed key={turn} s={s} i={q.i} result={result} onDone={judge} onOverrule={overrule} />}
      {done && <Answer s={s} i={q.i} level={false} open={setPeek} />}
      {steps?.map((step, j) => j <= picked.length && (
        <div key={j} className={`step ${j < picked.length ? 'past' : ''} ${step.blank ? 'use' : ''}`}>
          {step.blank && (!done || !right[j]) && <Blank s={s} ex={step.blank} filled={j < picked.length} tell={done} />}
          {!done && byUse && j === 1 && prompt}
          {!done && <p className="asks">{step.asks}</p>}
          {(!done || !right[j]) && <div className="opts">
            {step.choices.options.map((o, c) => {
              const state = j < picked.length ? (c === step.choices.answer ? 'right' : c === picked[j] ? 'wrong' : 'other') : ''
              return <button key={c} className={`opt ${state}`} disabled={j < picked.length} onClick={() => pick(c)} lang={step.ja ? 'ja' : undefined}>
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
            {allRight ? 'Right.' : two && result && result.meaning !== result.other ? `Partly: the ${!result.meaning ? 'meaning' : me.kind === GRAMMAR ? 'blank' : 'reading'} was missed.` : 'Not yet.'}
            {allRight ? <span className="muted"> How well did you know it?</span>
              : due !== undefined && <span className="muted"> It comes back in a few minutes.</span>}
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
          {allRight ? (
            <div className="grades" role="group" aria-label="How well did you know it?">
              {GRADES.map(({ g, name, key, means, typed }) => {
                const when = back(g)
                return <button key={g} ref={g === 'easy' ? goRef : undefined} className={g === 'easy' ? 'go' : undefined}
                  title={`${(q.typed && typed) || means}. It comes back in ${when}.`} onClick={() => next(g)}>
                  <span className="name">{name} <kbd>{key}</kbd></span>
                  <span className="when">{when}</span>
                </button>
              })}
            </div>
          ) : <button className="go" ref={goRef} onClick={() => next()}>Next <kbd>⏎</kbd></button>}
        </div>
      )}
      {foot}
      {nudge}
      {peek !== undefined && <CardView key={peek} s={s} i={peek} close={() => setPeek(undefined)} />}
    </section>
  )
}
