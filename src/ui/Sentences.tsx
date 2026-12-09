import { useState } from 'react'
import type { Sentence } from '../data/types.ts'
import { sentenceKey } from '../quiz/cloze.ts'
import type { Session } from '../store/session.ts'
import { Furigana } from './Furigana.tsx'
import { useSession } from './useSession.ts'

/** Where a sentence is from: a Tatoeba sentence by its number; one of the Kyoto corpus by the Wikipedia article it
 * is a sentence of (kyoto:龍安寺); anything else by name. */
function Source({ src }: { src: number | string }) {
  if (typeof src === 'number') return <a className="src" href={`https://tatoeba.org/sentences/show/${src}`} target="_blank" rel="noreferrer" title={`Tatoeba sentence ${src}`}>Tatoeba</a>
  if (src === 'hanabira') return <a className="src" href="https://hanabira.org" target="_blank" rel="noreferrer" title="Written for a lesson of hanabira.org">hanabira.org</a>
  if (src.startsWith('kyoto:')) {
    const title = src.slice(6)
    return <a className="src" href={`https://ja.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`} target="_blank" rel="noreferrer"
      title={`From the Japanese Wikipedia article ${title}, translated by NICT. Its furigana is a machine's.`}>Wikipedia</a>
  }
  return <span className="src">{src}</span>
}

/** One sentence. A tap on it shows all its furigana. Its flag says it is a bad example of the item. */
function One({ s, ex, flag }: { s: Session; ex: Sentence; flag: () => void }) {
  const [all, setAll] = useState(false)
  const [ja, en, src, ...marks] = ex
  return (
    <li>
      <button className="ja" onClick={() => setAll(a => !a)} aria-pressed={all} title={all ? 'Show furigana only where needed' : 'Show all furigana'}>
        <Furigana text={ja} known={s.reads} all={all} marks={marks.filter(m => m !== undefined)} />
      </button>
      <span className="en">{en} <Source src={src} />
        <button className="flag" onClick={flag} title="A bad example: do not show it again">Bad example?</button>
      </span>
    </li>
  )
}

/** Example sentences, what they are examples of marked. Furigana is over the kanji not yet learned; a tap on a
 * sentence shows all of it. of: the item each is an example of (one for all, or one each). A sentence the learner
 * flags for its item is not shown again, here or in a question; one just flagged can be taken back. */
export function Sentences({ s, list, of }: { s: Session; list: Sentence[]; of: number | number[] }) {
  useSession(s)
  const [gone, setGone] = useState<{ of: number; key: number | string }[]>([])
  const left = list.map((ex, j) => ({ ex, of: typeof of === 'number' ? of : of[j], key: sentenceKey(ex) })).filter(x => !s.flagsOf(x.of).includes(x.key))
  if (!left.length && !gone.length) return null
  return <>
    {left.length > 0 && <ul className="examples">
      {left.map(x => <One key={`${x.of}:${x.key}`} s={s} ex={x.ex} flag={() => { setGone(g => [...g, x]); void s.flag(x.of, x.key, true) }} />)}
    </ul>}
    {gone.length > 0 && <p className="muted small flagged" role="status">
      {gone.length === 1 ? 'That sentence' : `Those ${gone.length} sentences`} will not be shown again.{' '}
      <button className="link" onClick={() => { for (const x of gone) void s.flag(x.of, x.key, false); setGone([]) }}>Undo</button>
    </p>}
  </>
}
