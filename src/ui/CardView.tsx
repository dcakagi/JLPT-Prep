import { useEffect, useRef, useState } from 'react'
import { standing } from '../core/queue.ts'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'
import { STANDING_NAME } from './text.ts'
import { useSession } from './useSession.ts'

/** A card looked up from another, over the page until it is closed. From it, the cards it names can be looked up
 * in turn, and Back returns through them. mark: the card also says how the item stands, and lets the learner say
 * that they know it, or do not. */
export function CardView({ s, i, close, mark }: { s: Session; i: number; close: () => void; mark?: boolean }) {
  useSession(s)
  const [trail, setTrail] = useState([i])
  const at = trail[trail.length - 1]
  const box = useRef<HTMLDivElement>(null)
  const st = standing(s.study, at)
  // the panel has the focus, also once a button in it has gone with what it did
  useEffect(() => { box.current?.focus() }, [at, st])
  // Escape closes it wherever the focus is
  const shut = useRef(close)
  shut.current = close
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut.current() } }
    addEventListener('keydown', on, true)
    return () => removeEventListener('keydown', on, true)
  }, [])
  return (
    <div className="sheet" onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div className="panel" role="dialog" aria-modal="true" aria-label="Card" tabIndex={-1} ref={box}>
        <div className="sheetbar">
          {trail.length > 1 ? <button onClick={() => setTrail(t => t.slice(0, -1))}>‹ Back</button> : <span />}
          <button onClick={close} aria-label="Close">Close <kbd>esc</kbd></button>
        </div>
        <Answer s={s} i={at} open={j => setTrail(t => [...t, j])} />
        {mark && <div className="standing">
          <span className="muted small"><span className={`dot ${st}`} /> {STANDING_NAME[st]}</span>
          {st !== 'known' && <button onClick={() => void s.mark([at], true, Date.now())}>I know this</button>}
          {st !== 'learning' && <button onClick={() => void s.mark([at], false, Date.now())}>I don't know this</button>}
        </div>}
      </div>
    </div>
  )
}
