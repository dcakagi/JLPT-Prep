// Stroke order and components from KanjiVG (https://kanjivg.tagaini.net, CC BY-SA 3.0, © Ulrich Apel).
//
// One file holds every kanji as nested groups of strokes: the groups are its components, the paths its strokes in
// the order they are written, in a 109 × 109 box.

export type Drawn = { strokes: string[]; parts: string[] }

/** A path with a decimal less: a tenth of a unit in a box of 109 cannot be seen, and the file is a quarter smaller.
 * A path may run its numbers together where a sign or a point shows where the next begins (3-0.04, 0.5.5): a
 * number that loses its sign or its point by rounding gets a space to keep it apart. */
export const shorter = (d: string) => d.replace(/-?\d*\.\d+/g, (n, at: number, all: string) => {
  const r = (Math.round(+n * 10) / 10).toString().replace(/^(-?)0\./, '$1.')
  const before = n.startsWith('-') && !r.startsWith('-') && /[\d.]/.test(all[at - 1] ?? '') ? ' ' : ''
  const after = !r.includes('.') && all[at + n.length] === '.' ? ' ' : ''
  return before + r + after
}).replace(/\s*([A-Za-z,])\s*/g, '$1').replace(/\s+/g, ' ').trim()

/** The strokes and the components of each kanji wanted. A component is what a first-level group is said to be
 * (the form it comes from, where it is a variant: 艹 is 艸); a group that is said to be nothing is looked into. */
export function readKanjiVG(xml: string, wanted: Set<string>): Map<string, Drawn> {
  const out = new Map<string, Drawn>()
  for (const m of xml.matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">([\s\S]*?)<\/kanji>/g)) {
    const ch = String.fromCodePoint(parseInt(m[1], 16))
    if (!wanted.has(ch)) continue
    const strokes: string[] = [], parts: string[] = []
    // open: for each group above, whether a component was named at or above it
    const named: boolean[] = []
    for (const t of m[2].matchAll(/<g\b([^>]*)>|<\/g>|<path\b[^>]*\bd="([^"]+)"/g)) {
      if (t[2]) { strokes.push(shorter(t[2])); continue }
      if (t[0] === '</g>') { named.pop(); continue }
      const depth = named.length, attr = (name: string) => new RegExp(`kvg:${name}="([^"]+)"`).exec(t[1])?.[1]
      const el = attr('original') ?? attr('element')
      const under = named[depth - 1] ?? false
      const is = depth > 0 && !under && !!el && el !== ch
      if (is && !parts.includes(el)) parts.push(el)
      named.push(under || is)
    }
    out.set(ch, { strokes, parts })
  }
  return out
}
