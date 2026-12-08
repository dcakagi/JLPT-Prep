import { type ReactNode } from 'react'
import { pieces } from '../core/furigana.ts'
import { isKanji } from '../core/ja.ts'

/** A sentence with its furigana (furigana.ts). Furigana is shown over what has a kanji the reader does not know
 * yet (`known` says which they do), or over everything if `all`. The stretches in `marks` (a from and a to for
 * each, counted in the sentence without furigana) are marked: what the sentence is an example of. */
export function Furigana({ text, known, all, marks = [] }: { text: string; known?: (ch: string) => boolean; all?: boolean; marks?: number[] }) {
  const hit = (a: number, b: number) => marks.some((from, j) => j % 2 === 0 && a < marks[j + 1] && b > from)
  const out: ReactNode[] = []
  for (const p of pieces(text)) {
    const end = p.at + p.base.length
    if (p.ruby === undefined) {
      // plain text: cut where the marked stretch begins and ends
      const cuts = [p.at, ...[...new Set(marks)].filter(c => c > p.at && c < end).sort((a, b) => a - b), end]
      for (let j = 0; j + 1 < cuts.length; j++) {
        const part = p.base.slice(cuts[j] - p.at, cuts[j + 1] - p.at)
        out.push(hit(cuts[j], cuts[j + 1]) ? <mark key={`${p.at}.${j}`}>{part}</mark> : part)
      }
      continue
    }
    const show = all || !known || [...p.base].some(ch => isKanji(ch) && !known(ch))
    const body = show ? <ruby key={p.at}>{p.base}<rt>{p.ruby}</rt></ruby> : p.base
    out.push(hit(p.at, end) ? <mark key={`m${p.at}`}>{body}</mark> : body)
  }
  return <span lang="ja" className="furi">{out}</span>
}
