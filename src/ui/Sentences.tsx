import { useState } from 'react'
import type { Sentence } from '../data/types.ts'
import type { Session } from '../store/session.ts'
import { Furigana } from './Furigana.tsx'

/** Where a sentence is from: a Tatoeba sentence by its number, anything else by name. */
function Source({ src }: { src: number | string }) {
  return typeof src === 'number'
    ? <a className="src" href={`https://tatoeba.org/sentences/show/${src}`} target="_blank" rel="noreferrer" title={`Tatoeba sentence ${src}`}>Tatoeba</a>
    : src === 'hanabira' ? <a className="src" href="https://hanabira.org" target="_blank" rel="noreferrer" title="Written for a lesson of hanabira.org">hanabira.org</a>
    : <span className="src">{src}</span>
}

function One({ s, ex }: { s: Session; ex: Sentence }) {
  const [all, setAll] = useState(false)
  const [ja, en, src, ...marks] = ex
  return (
    <li>
      <button className="ja" onClick={() => setAll(a => !a)} aria-pressed={all} title={all ? 'Show furigana only where needed' : 'Show all furigana'}>
        <Furigana text={ja} known={s.reads} all={all} marks={marks.filter(m => m !== undefined)} />
      </button>
      <span className="en">{en} <Source src={src} /></span>
    </li>
  )
}

/** Example sentences, what they are examples of marked. Furigana is over the kanji not yet learned; a tap on a
 * sentence shows all of it. */
export function Sentences({ s, list }: { s: Session; list: Sentence[] }) {
  if (!list.length) return null
  return <ul className="examples">{list.map((ex, j) => <One key={`${ex[2]}:${j}`} s={s} ex={ex} />)}</ul>
}
