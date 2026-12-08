import { useEffect, useRef, useState } from 'react'
import type { Session } from '../store/session.ts'
import { Answer } from './Answer.tsx'

/** A card looked up from another, over the page until it is closed. From it, the cards it names can be looked up
 * in turn, and Back returns through them. */
export function CardView({ s, i, close }: { s: Session; i: number; close: () => void }) {
  const [trail, setTrail] = useState([i])
  const at = trail[trail.length - 1]
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [at])
  return (
    <div className="sheet" onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div className="panel" role="dialog" aria-modal="true" aria-label="Card" tabIndex={-1} ref={box}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
        <div className="sheetbar">
          {trail.length > 1 ? <button onClick={() => setTrail(t => t.slice(0, -1))}>‹ Back</button> : <span />}
          <button onClick={close} aria-label="Close">Close <kbd>esc</kbd></button>
        </div>
        <Answer s={s} i={at} open={j => setTrail(t => [...t, j])} />
      </div>
    </div>
  )
}
