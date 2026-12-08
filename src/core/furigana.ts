// Sentences with furigana as Tatoeba's transcriptions write them: すぐに[戻|もど]ります。
// In brackets, what is written, then how it is read: one reading for each character ([場所|ば|しょ]), or one for
// all of it ([今日|きょう|], [大人|おとな]).

/** A stretch of a sentence: what is written, how it is read if that is said, and where it begins in the sentence
 * without its furigana. */
export type Piece = { base: string; ruby?: string; at: number }

export function pieces(text: string): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of text.matchAll(/\[([^|\]]*)\|([^\]]*)\]|[^[]+|\[/g)) {
    if (m[1] === undefined) { out.push({ base: m[0], at }); at += m[0].length; continue }
    const chars = [...m[1]], read = m[2].split('|')
    if (read.length === chars.length && read.every(Boolean)) for (const [j, ch] of chars.entries()) { out.push({ base: ch, ruby: read[j], at }); at += ch.length }
    else { out.push({ base: m[1], ruby: read.join(''), at }); at += m[1].length }
  }
  return out
}

/** A sentence without its furigana. */
export const plain = (text: string) => pieces(text).map(p => p.base).join('')
