import { KANJI, WORD } from '../core/queue.ts'
import { status } from '../core/srs.ts'
import { keyOf, shown, type Data } from '../data/deck.ts'
import type { KanjiDetail, WordDetail } from '../data/types.ts'
import type { Session } from '../store/session.ts'
import { levelName, posLabel } from './text.ts'
import { useDetail } from './useSession.ts'

/** A kun reading as written: あ.う is あう with the part outside the kanji lighter. */
function Kun({ r }: { r: string }) {
  const [stem, tail] = r.split('.')
  return <span>{stem}{tail && <span className="tail">{tail}</span>}</span>
}

function WordBody({ d, i, s }: { d: Data; i: number; s: Session }) {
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
    {parts.length > 0 && (
      <ul className="parts">
        {parts.map(k => {
          const kanji = shown(d, k), st = status(s.study.cards[k])
          return <li key={k}><span className="ch" lang="ja">{kanji.form}</span><span>{kanji.gloss}</span><span className={`dot ${st}`} title={st} /></li>
        })}
      </ul>
    )}
  </>
}

function KanjiBody({ d, i }: { d: Data; i: number }) {
  const me = shown(d, i), more = useDetail('k', me.row) as KanjiDetail | undefined
  const { k } = d.index
  const on = k.on[me.row] ? k.on[me.row].split(',') : [], kun = k.kun[me.row] ? k.kun[me.row].split(',') : []
  // the words it is most met in
  const words = [...(d.deck.usedIn[i] ?? [])].sort((a, b) => d.deck.use[b] - d.deck.use[a]).slice(0, 6)
  return <>
    <dl className="readings">
      {on.length > 0 && <><dt>on</dt><dd lang="ja">{on.join('、')}</dd></>}
      {kun.length > 0 && <><dt>kun</dt><dd lang="ja">{kun.map((r, j) => <span key={r}>{j > 0 && '、'}<Kun r={r} /></span>)}</dd></>}
    </dl>
    <p className="meanings">{(more?.m ?? [me.gloss]).join('; ')}</p>
    {words.length > 0 && (
      <ul className="words">
        {words.map(w => { const word = shown(d, w); return <li key={w}><span lang="ja"><b>{word.form}</b> {word.readings[0]}</span><span className="muted">{word.gloss}</span></li> })}
      </ul>
    )}
  </>
}

/** An item in full, as shown after its question. */
export function Answer({ s, i, level = true }: { s: Session; i: number; level?: boolean }) {
  const d = s.data, me = shown(d, i)
  return (
    <div className="answer">
      <div className="head">
        <span className={`form ${[...me.form].length > 4 ? 'long' : ''}`} lang="ja">{me.form}</span>
        {me.kind === WORD && me.readings.length > 0 && <span className="reading" lang="ja">{me.readings.join('、')}</span>}
        {level && <span className={`badge n${me.level}`}>{levelName(me.level)}</span>}
      </div>
      {me.kind === KANJI ? <KanjiBody d={d} i={i} /> : keyOf(d, i) === 'w' ? <WordBody d={d} i={i} s={s} /> : <p>{me.gloss}</p>}
    </div>
  )
}
