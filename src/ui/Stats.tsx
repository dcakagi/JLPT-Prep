import { useState } from 'react'
import { SCALE } from '../core/placement.ts'
import { KINDS, standing, type Kind, type Standing } from '../core/queue.ts'
import { DAY } from '../core/srs.ts'
import { dayOf, type Day, type Session } from '../store/session.ts'
import { KINDS_NAME, levelName } from './text.ts'
import { useSession } from './useSession.ts'

const LEVELS = [5, 4, 3, 2, 1]
/** The parts of a level, in the order they are drawn: the surest first. What is new is the rest of the bar. */
const PARTS: [Standing, string][] = [['known', 'Known'], ['assumed', 'Assumed'], ['learning', 'Learning'], ['new', 'New']]
const n = (x: number) => x.toLocaleString('en')

/** A whole split into its parts: a thin bar, read with the figures beside it. */
function Split({ parts, of, label }: { parts: Record<Standing, number>; of: number; label: string }) {
  return (
    <div className="split" role="img" aria-label={`${label}: ${PARTS.map(([st, name]) => `${n(parts[st])} ${name.toLowerCase()}`).join(', ')}`}>
      {PARTS.map(([st, name]) => parts[st] > 0 && <span key={st} className={`part ${st}`} style={{ flexGrow: parts[st] }} title={`${name}: ${n(parts[st])} of ${n(of)}`} />)}
    </div>
  )
}

/** A round number at or above x, for the top of an axis: 10, 20, 50, 100, 200… */
const roundUp = (x: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(x, 10))); return [1, 2, 5, 10].map(m => m * p).find(v => v >= x)! }

const SPAN = 30

/** Questions answered on each of the last days: one column a day, the day's figures on hover or focus, and all of
 * them as a table under it. */
function Activity({ days, now }: { days: Record<string, Day>; now: number }) {
  const [at, setAt] = useState<number>()
  const list = Array.from({ length: SPAN }, (_, j) => {
    const t = now - (SPAN - 1 - j) * DAY, d = new Date(t)
    return { key: dayOf(t), name: d.toLocaleDateString('en', { month: 'short', day: 'numeric' }), day: days[dayOf(t)] ?? { n: 0, ok: 0, fresh: 0 } }
  })
  const top = roundUp(Math.max(...list.map(x => x.day.n)))
  const some = list.some(x => x.day.n > 0)
  const told = at === undefined ? undefined : list[at]
  return (
    <figure className="activity">
      <figcaption>Questions a day, last {SPAN} days</figcaption>
      <div className="plot">
        <div className="yaxis" aria-hidden="true"><span>{n(top)}</span><span>{n(top / 2)}</span><span>0</span></div>
        <div className="cols" onPointerLeave={() => setAt(undefined)}>
          <div className="grid" aria-hidden="true"><i /><i /><i /></div>
          {list.map((x, j) => (
            <div key={x.key} className={`col ${at === j ? 'at' : ''}`} tabIndex={0} role="img"
              aria-label={`${x.name}: ${n(x.day.n)} questions, ${n(x.day.ok)} right, ${n(x.day.fresh)} new`}
              onPointerEnter={() => setAt(j)} onFocus={() => setAt(j)} onBlur={() => setAt(undefined)}>
              {x.day.n > 0 && <span className="bar" style={{ height: `${Math.max(2, x.day.n / top * 100)}%` }}>
                {j === SPAN - 1 && <span className="tip">{n(x.day.n)}</span>}
              </span>}
            </div>
          ))}
          {told && <div className="told" style={at! < SPAN / 2 ? { left: `${(at! + 0.5) / SPAN * 100}%` } : { right: `${(SPAN - at! - 0.5) / SPAN * 100}%` }}>
            <div><b>{n(told.day.n)}</b> {told.day.n === 1 ? 'question' : 'questions'}</div>
            <span>{n(told.day.ok)} right · {n(told.day.fresh)} new</span>
            <span>{at === SPAN - 1 ? 'Today' : told.name}</span>
          </div>}
        </div>
      </div>
      <div className="xaxis" aria-hidden="true"><span>{list[0].name}</span><span>{list[Math.floor(SPAN / 2)].name}</span><span>Today</span></div>
      {some && <details>
        <summary>These days as a table</summary>
        <table className="figures">
          <thead><tr><th>Day</th><th>Questions</th><th>Right</th><th>New</th></tr></thead>
          <tbody>{list.filter(x => x.day.n > 0).reverse().map(x => <tr key={x.key}><th>{x.name}</th><td>{n(x.day.n)}</td><td>{n(x.day.ok)}</td><td>{n(x.day.fresh)}</td></tr>)}</tbody>
        </table>
      </details>}
    </figure>
  )
}

/** How far the learner has come: today and the days before, and every kind and level by how its items stand. */
export function Stats({ s }: { s: Session }) {
  useSession(s)
  const d = s.data, now = Date.now(), today = s.today(now)
  // days in a row with a question, up to today, or to yesterday while today has none yet
  let streak = 0
  for (let t = today.n ? now : now - DAY; s.days[dayOf(t)]?.n; t -= DAY) streak++
  const week = Array.from({ length: 7 }, (_, j) => s.days[dayOf(now - j * DAY)]).filter(Boolean)
  const asked = week.reduce((a, x) => a + x.n, 0), right = week.reduce((a, x) => a + x.ok, 0)

  const zero = (): Record<Standing, number> => ({ new: 0, assumed: 0, learning: 0, known: 0 })
  const by = KINDS.map(() => Object.fromEntries([0, ...LEVELS].map(l => [l, zero()])) as Record<number, Record<Standing, number>>)
  for (let i = 0; i < d.deck.n; i++) { const st = standing(s.study, i), k = d.deck.kind[i]; by[k][d.level[i]][st]++; by[k][0][st]++ }
  const total = (p: Record<Standing, number>) => p.new + p.assumed + p.learning + p.known
  /** Where the level of a kind stands: how many of its items lie below it, and the level of the one at it. */
  const edge = (k: Kind) => {
    const count = d.from[k + 1] - d.from[k], below = Math.max(0, Math.min(count, Math.round(s.study.fits[k].mu / SCALE * count)))
    return { below, level: count ? d.level[d.from[k] + Math.min(count - 1, below)] : 0 }
  }

  return (
    <section className="panel stats viz">
      <h1>Stats</h1>
      <div className="tiles">
        <div className="tile"><span className="label">Questions today</span><b>{n(today.n)}</b><span className="sub">{n(today.ok)} right · {n(today.fresh)} new</span></div>
        <div className="tile"><span className="label">Days in a row</span><b>{n(streak)}</b><span className="sub">{today.n ? 'today included' : streak ? 'today not yet' : 'start today'}</span></div>
        <div className="tile"><span className="label">Right, last 7 days</span><b>{asked ? `${Math.round(right / asked * 100)}%` : '–'}</b><span className="sub">{asked ? `of ${n(asked)} questions` : 'no questions yet'}</span></div>
        <div className="tile"><span className="label">Being learned</span><b>{n(s.learning())}</b><span className="sub">{n(by.reduce((a, k) => a + k[0].known, 0))} known</span></div>
      </div>

      <Activity days={s.days} now={now} />

      <h2>Where you stand</h2>
      <ul className="legend">
        {PARTS.map(([st, name]) => <li key={st}><span className={`swatch ${st}`} />{name}</li>)}
      </ul>
      <p className="muted small">Known and learning: you answered. Assumed: far enough below your level to be taken as known, and not asked. New: still to come.</p>
      {KINDS.map(k => {
        const e = edge(k), all = total(by[k][0])
        return all > 0 && (
          <table key={k} className="figures stand">
            <caption>{KINDS_NAME[k]} <span className="muted">your level is put at about {n(e.below)} of {n(all)}{e.level ? `, in ${levelName(e.level)}` : ''}</span></caption>
            <thead><tr><th>Level</th><th aria-label="Share" />{PARTS.map(([st, name]) => <th key={st}>{name}</th>)}</tr></thead>
            <tbody>
              {LEVELS.map(l => total(by[k][l]) > 0 && (
                <tr key={l}>
                  <th><span className={`badge n${l}`}>{levelName(l)}</span></th>
                  <td className="wide"><Split parts={by[k][l]} of={total(by[k][l])} label={`${levelName(l)} ${KINDS_NAME[k].toLowerCase()}`} /></td>
                  {PARTS.map(([st]) => <td key={st}>{n(by[k][l][st])}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th>All</th><td className="wide"><Split parts={by[k][0]} of={all} label={`All ${KINDS_NAME[k].toLowerCase()}`} /></td>{PARTS.map(([st]) => <td key={st}>{n(by[k][0][st])}</td>)}</tr></tfoot>
          </table>
        )
      })}
    </section>
  )
}
