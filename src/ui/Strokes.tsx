import { useLayoutEffect, useRef, useState } from 'react'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A kanji drawn stroke by stroke over a faint copy of itself, in the order it is written; a tap draws it again.
 * paths: the strokes as SVG paths in KanjiVG's 109 × 109 box. */
export function Strokes({ paths }: { paths: string[] }) {
  const ref = useRef<SVGSVGElement>(null)
  const [run, setRun] = useState(0)
  useLayoutEffect(() => {
    const ink = [...ref.current?.querySelectorAll<SVGPathElement>('.ink path') ?? []]
    if (reduced() || !ink[0]?.animate) return
    let t = 250
    const anims = ink.map(p => {
      const len = p.getTotalLength(), ms = 140 + len * 4
      // the gap is longer than the stroke, and the line starts a little before it: its round end would show otherwise
      p.style.strokeDasharray = `${len} ${len + 8}`
      const a = p.animate([{ strokeDashoffset: len + 4 }, { strokeDashoffset: 0 }], { duration: ms, delay: t, fill: 'both', easing: 'ease-in-out' })
      t += ms + 90
      return a
    })
    return () => anims.forEach(a => a.cancel())
  }, [paths, run])
  return (
    <button className="strokes" onClick={() => setRun(r => r + 1)} title="Draw it again" aria-label={`Stroke order, ${paths.length} strokes. Draw it again`}>
      <svg ref={ref} viewBox="0 0 109 109" aria-hidden="true">
        <g className="guide">{paths.map((d, j) => <path key={j} d={d} />)}</g>
        <g className="ink">{paths.map((d, j) => <path key={j} d={d} />)}</g>
      </svg>
    </button>
  )
}
