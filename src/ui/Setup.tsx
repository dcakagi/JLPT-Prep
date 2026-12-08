import { useState } from 'react'
import type { Session } from '../store/session.ts'

const LEVELS: [level: number, name: string, says: string][] = [
  [0, 'New to Japanese', 'Start from the first kana words and kanji.'],
  [5, 'Around N5', 'Basic words and about 100 kanji.'],
  [4, 'Around N4', 'Everyday conversation, about 300 kanji.'],
  [3, 'Around N3', 'Everyday reading, about 650 kanji.'],
  [2, 'Around N2', 'Newspapers with some effort, about 1,000 kanji.'],
  [1, 'Around N1', 'Most of the jōyō kanji; polishing.'],
]

/** The first run: where the learner is now. */
export function Setup({ s }: { s: Session }) {
  const [busy, setBusy] = useState(false)
  return (
    <section className="panel setup">
      <h1>Where are you now?</h1>
      <p className="muted">
        What lies well below your level is taken as known and not asked. What lies around it is checked, and what
        lies above it is taught, the most useful first. A rough guess is enough: the estimate moves with every
        answer, and you can change it in Settings.
      </p>
      <div className="levels">
        {LEVELS.map(([level, name, says]) => (
          <button key={level} className="level" disabled={busy} onClick={() => { setBusy(true); void s.setLevel(level) }}>
            <b>{name}</b><span className="muted">{says}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
