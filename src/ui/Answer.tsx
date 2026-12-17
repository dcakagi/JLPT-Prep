import { useEffect, useRef, useState } from 'react'
import { GRAMMAR, KANJI, WORD } from '../core/queue.ts'
import { status } from '../core/srs.ts'
import { shown, type Data } from '../data/deck.ts'
import { itemId, type GrammarDetail, type KanjiDetail, type WordDetail } from '../data/types.ts'
import { sentenceKey } from '../quiz/cloze.ts'
import type { Session } from '../store/session.ts'
import { Sentences } from './Sentences.tsx'
import { Strokes } from './Strokes.tsx'
import { KIND_NAME, levelName, posLabel } from './text.ts'
import { useDetail, useDetails, useSession } from './useSession.ts'

/** Shows another item's card. */
type Open = (i: number) => void

/** A kun reading as written: あ.う is あう with the part outside the kanji lighter. */
function Kun({ r }: { r: string }) {
  const [stem, tail] = r.split('.')
  return <span>{stem}{tail && <span className="tail">{tail}</span>}</span>
}

function WordBody({ d, i, s, open }: { d: Data; i: number; s: Session; open?: Open }) {
  const me = shown(d, i), more = useDetail('w', me.row) as WordDetail | undefined
  const parts = d.deck.parts[i] ?? []
  return <>
    {more?.a?.length ? <p className="also muted">Also written <span lang="ja">{more.a.join('、')}</span></p> : null}
    {more?.kn && more.kn.length > 1 ? <p className="also muted">Also read <span lang="ja">{more.kn.slice(1).join('、')}</span></p> : null}
    <ol className="senses">
      {(more?.s ?? [{ p: '', g: [me.gloss] }]).slice(0, 6).map((sense, j) => (
        <li key={j}>
          {sense.g.join('; ')}
          {(sense.p || sense.n) && <span className="tag"> {[posLabel(sense.p), sense.n].filter(Boolean).join(' · ')}</span>}
        </li>
      ))}
    </ol>
    {more?.ex?.length ? <><h2>Examples</h2><Sentences s={s} list={more.ex} of={i} /></> : null}
    {parts.length > 0 && <>
      <h2>Kanji</h2>
      <ul className="rows parts">
        {parts.map(k => {
          const kanji = shown(d, k), st = status(s.study.cards[k])
          return <li key={k}><button disabled={!open} onClick={() => open?.(k)}>
            <span className="ch" lang="ja">{kanji.form}</span><span>{kanji.gloss}</span><span className={`dot ${st}`} title={st} />
          </button></li>
        })}
      </ul>
    </>}
  </>
}

/** How many of a kanji's words give a sentence to its card. */
const FROM_WORDS = 3

function KanjiBody({ d, i, s, open }: { d: Data; i: number; s: Session; open?: Open }) {
  const me = shown(d, i), more = useDetail('k', me.row) as KanjiDetail | undefined
  const { k } = d.index
  const on = k.on[me.row] ? k.on[me.row].split(',') : [], kun = k.kun[me.row] ? k.kun[me.row].split(',') : []
  // the words it is most met in; its sentences are theirs, one of each: the first the learner has not flagged
  const words = [...(d.deck.usedIn[i] ?? [])].sort((a, b) => d.deck.use[b] - d.deck.use[a]).slice(0, 6)
  const theirs = useDetails('w', words.map(w => shown(d, w).row)) as (WordDetail | undefined)[]
  const examples = theirs.flatMap((w, j) => {
    const flagged = s.flagsOf(words[j]), ex = w?.ex?.find(ex => !flagged.includes(sentenceKey(ex)))
    return ex ? [{ ex, of: words[j] }] : []
  }).slice(0, FROM_WORDS)
  return <>
    <div className="drawn">
      {more?.st?.length ? <Strokes paths={more.st} /> : <div className="strokes none" />}
      <div>
        <dl className="readings">
          {on.length > 0 && <><dt>on</dt><dd lang="ja">{on.join('、')}</dd></>}
          {kun.length > 0 && <><dt>kun</dt><dd lang="ja">{kun.map((r, j) => <span key={r}>{j > 0 && '、'}<Kun r={r} /></span>)}</dd></>}
        </dl>
        <p className="meanings">{(more?.m ?? [me.gloss]).join('; ')}</p>
        <p className="muted small">{k.sc[me.row]} strokes{more?.gr ? ` · ${more.gr <= 6 ? `taught in grade ${more.gr}` : 'taught in secondary school'}` : ''}</p>
      </div>
    </div>
    {more?.parts?.length ? <>
      <h2>Made of</h2>
      <ul className="made">
        {more.parts.map(([part, means]) => {
          const at = d.at.get(itemId('k', part))
          return <li key={part}><button disabled={!open || at === undefined || at === i} onClick={() => at !== undefined && open?.(at)}>
            <span className="ch" lang="ja">{part}</span>{means && <span>{means}</span>}
          </button></li>
        })}
      </ul>
    </> : null}
    {words.length > 0 && <>
      <h2>Words</h2>
      <ul className="rows words">
        {words.map(w => {
          const word = shown(d, w)
          return <li key={w}><button disabled={!open} onClick={() => open?.(w)}>
            <span lang="ja"><b>{word.form}</b> {word.readings[0]}</span><span className="muted">{word.gloss}</span>
          </button></li>
        })}
      </ul>
    </>}
    {theirs.some(w => w?.ex?.length) && <><h2>Examples</h2><Sentences s={s} list={examples.map(x => x.ex)} of={examples.map(x => x.of)} /></>}
  </>
}

/** A grammar pattern: what it means, how it is formed, and sentences that have it: real ones, and where those are
 * few, the ones written for its lesson. */
function GrammarBody({ d, i, s }: { d: Data; i: number; s: Session }) {
  const me = shown(d, i), more = useDetail('g', me.row) as GrammarDetail | undefined
  const said = more && more.short.replace(/\.$/, '') !== me.gloss ? more.short : undefined
  return <>
    <p className="meanings">{me.gloss}</p>
    {said && <p>{said}</p>}
    {more?.form && <p className="formed"><span className="tag">Formed </span><span lang="ja">{more.form}</span></p>}
    {more?.long && <p className="muted explained">{more.long}</p>}
    {more?.ex?.length ? <><h2>Examples</h2><Sentences s={s} list={more.ex} of={i} /></> : null}
    {more?.hx?.length ? <>
      <h2>{more.ex?.length ? 'More examples, written for the lesson' : 'Examples written for the lesson'}</h2>
      <Sentences s={s} list={more.hx} of={i} />
      <p className="muted small">Not from real text, and their furigana is a machine's.</p>
    </> : null}
  </>
}

/** The learner's own note on an item: written under its card, and kept when the field is left. */
function Note({ s, i, open }: { s: Session; i: number; open: boolean }) {
  const saved = s.noteOf(i)
  const [text, setText] = useState(saved)
  // kept when the field is left, when the card is closed with the field still in use, and when the app goes out
  // of sight with it in use (on a phone, the last that is heard before the page may be dropped)
  const keep = useRef(() => {})
  keep.current = () => { if (text.trim() !== s.noteOf(i)) void s.note(i, text) }
  useEffect(() => {
    const away = () => { if (document.visibilityState === 'hidden') keep.current() }
    document.addEventListener('visibilitychange', away)
    return () => { document.removeEventListener('visibilitychange', away); keep.current() }
  }, [])
  if (!open && !saved) return null
  return <textarea className="note" aria-label="Your note" placeholder="Your note: a way to remember it, a correction, a sentence of your own" rows={2}
    value={text} autoFocus={open && !saved} onChange={e => setText(e.target.value)} onBlur={() => keep.current()} />
}

/** An item in full, as shown after its question. open: shows another item's card, where one is named.
 * At its head the learner can put the item in their flashcard pile (pile: unless it is shown as a flashcard,
 * which has its own way out), and star it, to find it again and go through it with the others starred (Browse).
 * At its foot they can hide it: one that is wrong, or not worth their while, is then never asked. */
export function Answer({ s, i, level = true, open, pile = true }: { s: Session; i: number; level?: boolean; open?: Open; pile?: boolean }) {
  useSession(s)
  const d = s.data, me = shown(d, i), hidden = s.hidden(i), starred = s.starred(i), carded = s.inPile(i)
  const [noting, setNoting] = useState<number>()        // the item a note was asked for
  return (
    <div className="answer">
      <div className="head">
        <span className={`form ${me.kind === GRAMMAR ? 'pattern' : [...me.form].length > 4 ? 'long' : ''}`} lang="ja">{me.form}</span>
        {me.kind === WORD && me.readings.length > 0 && <span className="reading" lang="ja">{me.readings.join('、')}</span>}
        {level && <span className={`badge n${me.level}`}>{levelName(me.level)}</span>}
        {pile && <button className={`pile ${carded ? 'on' : ''}`} aria-pressed={carded}
          title={carded ? 'In your flashcards. Take it out' : 'Put this in your flashcards'}
          onClick={() => void s.toPile([i], !carded, Date.now())}>{carded ? '✓' : '+'} Flashcards</button>}
        <button className={`star ${starred ? 'on' : ''}`} aria-label="Star" aria-pressed={starred}
          title={starred ? 'Starred: listed under Browse. Take the star off' : 'Star this, to find it again under Browse'}
          onClick={() => void s.star([i], !starred, Date.now())}>{starred ? '★' : '☆'}</button>
      </div>
      {me.kind === KANJI ? <KanjiBody key={i} d={d} i={i} s={s} open={open} /> : me.kind === WORD ? <WordBody key={i} d={d} i={i} s={s} open={open} /> : <GrammarBody key={i} d={d} i={i} s={s} />}
      <Note key={`note${i}`} s={s} i={i} open={noting === i} />
      <p className="manage muted small">
        {!s.noteOf(i) && noting !== i && <><button className="link" onClick={() => setNoting(i)}>Add a note</button>{' · '}</>}
        {hidden ? 'Hidden: this will not be asked. ' : ''}
        <button className="link" onClick={() => void s.hide([i], !hidden)}>{hidden ? 'Ask it again' : `Never ask this ${KIND_NAME[me.kind].toLowerCase()}${me.kind === GRAMMAR ? ' pattern' : ''}`}</button>
      </p>
    </div>
  )
}
