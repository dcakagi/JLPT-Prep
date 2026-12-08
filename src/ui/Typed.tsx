import { useRef, useState } from 'react'
import { hasKanji } from '../core/ja.ts'
import { meant } from '../core/meaning.ts'
import { reads } from '../core/romaji.ts'
import type { Result } from '../core/study.ts'
import { shown } from '../data/deck.ts'
import type { WordDetail } from '../data/types.ts'
import type { Session } from '../store/session.ts'
import { useDetail } from './useSession.ts'

/** A word that is known, asked the hard way: its reading is typed, in kana or romaji, and its meaning, in
 * English. A word asked in kana has only a meaning to type.
 *
 * Checked: each field turns green or red where it stands. The check of a meaning knows only the dictionary's
 * words, so one marked wrong can be overruled ("I was right"). A reading that is right for another word written
 * the same (一日 is いちにち and ついたち) is not wrong: the learner is told and asked again.
 * Enter moves from the reading to the meaning, then checks. Nothing typed is "don't know". */
export function Typed({ s, i, result, onDone, onOverrule }: {
  s: Session; i: number
  /** How it was judged, once it was. */
  result?: Result
  onDone: (r: Result) => void
  /** The meaning was right after all. */
  onOverrule: () => void
}) {
  const d = s.data, me = shown(d, i), two = me.readings.length > 0
  const more = useDetail('w', me.row) as WordDetail | undefined
  const [reading, setReading] = useState('')
  const [meaning, setMeaning] = useState('')
  const [twin, setTwin] = useState<string>()
  const readingRef = useRef<HTMLInputElement>(null), meaningRef = useRef<HTMLInputElement>(null)

  const check = () => {
    if (result) return
    const read = !two || me.readings.some(r => reads(reading, r))
    if (two && !read && reading.trim()) {
      // another word written the same, read as typed: not this card's reading, and not a mistake
      const { f, r } = d.index.w
      const other = f.some((form, row) => form === me.form && row !== me.row && r[row].split('|').some(x => x && reads(reading, x)))
      if (other && twin !== reading) { setTwin(reading); setReading(''); readingRef.current?.focus(); return }
    }
    // every gloss of the word is a meaning of it: the short one of the quiz, and all the dictionary gives
    const glosses = [me.gloss, ...(more?.s.flatMap(sense => sense.g) ?? [])]
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()      // a phone's keyboard goes, the answer shows
    onDone({ meaning: meant(meaning, ...glosses), other: read })
  }
  const field = (ok?: boolean) => `field ${ok === undefined ? '' : ok ? 'right' : 'wrong'}`

  return (
    <form className="typed" onSubmit={e => { e.preventDefault(); check() }}>
      {!result && <p className="asks">{two ? 'How is it read, and what does it mean?' : 'What does it mean?'}</p>}
      {two && <>
        {/* kana or romaji; kanji, an input method's conversion, is not a reading */}
        <input ref={readingRef} className={field(result?.other)} value={reading} readOnly={!!result} autoFocus
          onChange={e => setReading(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !result && !e.nativeEvent.isComposing) { e.preventDefault(); if (!e.repeat && !hasKanji(reading)) meaningRef.current?.focus() } }}
          placeholder="reading: kana or romaji" aria-label="Reading, in kana or romaji" pattern="[^一-鿿]*" title="In kana or romaji, not kanji"
          lang="ja" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="next" />
        {twin && !result && <p className="hint muted" role="status"><span lang="ja">{twin}</span> is another word written this way. This one is read differently.</p>}
      </>}
      <div className="with">
        <input ref={meaningRef} className={field(result?.meaning)} value={meaning} readOnly={!!result} autoFocus={!two}
          onChange={e => setMeaning(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.repeat || e.nativeEvent.isComposing)) e.preventDefault() }}
          placeholder="meaning, in English" aria-label="Meaning, in English" autoCapitalize="none" autoComplete="off" enterKeyHint="done" />
        {result && !result.meaning && meaning.trim() && <button type="button" className="overrule" onClick={onOverrule}>I was right</button>}
      </div>
      {!result && <div className="buttons">
        <button className="go" type="submit">Check <kbd>⏎</kbd></button>
        <button type="button" className="dunno" onClick={() => onDone({ meaning: false, other: !two })}>Don't know</button>
      </div>}
    </form>
  )
}
