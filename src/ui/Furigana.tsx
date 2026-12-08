import { type ReactNode } from 'react'
import { pieces } from '../core/furigana.ts'
import { isKanji } from '../core/ja.ts'

/** A sentence with its furigana (furigana.ts). Furigana is shown over what has a kanji the reader does not know
 * yet (`known` says which they do), or over everything if `all`. The stretches in `marks` (a from and a to for
 * each, counted in the sentence without furigana) are marked: what the sentence is an example of. With `blank`
 * each is left out, and a gap stands in its place: the sentence as a question. */
export function Furigana({ text, known, all, marks = [], blank }: { text: string; known?: (ch: string) => boolean; all?: boolean; marks?: number[]; blank?: boolean }) {
  const span = (a: number, b: number) => { for (let j = 0; j + 1 < marks.length; j += 2) if (a < marks[j + 1] && b > marks[j]) return j; return -1 }
  const out: ReactNode[] = [], gaps = new Set<number>()
  const put = (a: number, b: number, body: ReactNode, key: string) => {
    const j = span(a, b)
    if (j < 0) out.push(body)
    else if (!blank) out.push(<mark key={key}>{body}</mark>)
    else if (!gaps.has(j)) { gaps.add(j); out.push(<span key={`gap${j}`} className="gap" role="img" aria-label="blank" />) }
  }
  for (const p of pieces(text)) {
    const end = p.at + p.base.length
    if (p.ruby === undefined) {
      // plain text: cut where the marked stretches begin and end
      const cuts = [p.at, ...[...new Set(marks)].filter(c => c > p.at && c < end).sort((a, b) => a - b), end]
      for (let j = 0; j + 1 < cuts.length; j++) put(cuts[j], cuts[j + 1], p.base.slice(cuts[j] - p.at, cuts[j + 1] - p.at), `${p.at}.${j}`)
      continue
    }
    const show = all || !known || [...p.base].some(ch => isKanji(ch) && !known(ch))
    put(p.at, end, show ? <ruby key={p.at}>{p.base}<rt>{p.ruby}</rt></ruby> : p.base, `m${p.at}`)
  }
  return <span lang="ja" className="furi">{out}</span>
}
