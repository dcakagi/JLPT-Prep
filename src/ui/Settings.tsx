import { useRef, useState } from 'react'
import { GRAMMAR, KINDS } from '../core/queue.ts'
import { exportBackup, importBackup, parseBackup, type Backup } from '../store/backup.ts'
import { dayOf, type Session } from '../store/session.ts'
import { KINDS_NAME, levelName } from './text.ts'
import { applyTheme, loadTheme, type Theme } from './theme.ts'
import { useSession } from './useSession.ts'

const PACES: [number, string][] = [[-1.4, 'Much more review'], [-0.7, 'More review'], [0, 'Balanced'], [0.7, 'More new items'], [1.4, 'Many more new items']]
const FLOORS: [number, string][] = [[5, 'every 5 questions'], [10, 'every 10 questions'], [20, 'every 20 questions'], [0, 'no minimum']]

/** Hands a backup to the learner: the share sheet on a phone, a download elsewhere. */
async function save(b: Backup): Promise<void> {
  const name = `jlpt-prep-${dayOf(b.at)}.json`
  const file = new File([JSON.stringify(b)], name, { type: 'application/json' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return } catch (e) { if ((e as Error).name === 'AbortError') throw e }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

export function Settings({ s }: { s: Session }) {
  useSession(s)
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [note, setNote] = useState<{ ok: boolean; text: string }>()
  const [pending, setPending] = useState<Backup>()
  const file = useRef<HTMLInputElement>(null)
  const { settings } = s
  const cards = s.study.cards.reduce((a, c) => a + (c ? 1 : 0), 0)
  const has = KINDS.map(k => s.data.from[k + 1] > s.data.from[k])
  const hid = s.hid.size, flagged = Object.values(s.flags).reduce((n, list) => n + list.length, 0)

  const doExport = async () => {
    const now = Date.now()
    try { await save(exportBackup(s, now)); await s.setMeta({ backup: now }); setNote({ ok: true, text: 'Backup saved.' }) }
    catch (e) { if ((e as Error).name !== 'AbortError') setNote({ ok: false, text: `Could not save the backup: ${(e as Error).message}` }) }
  }
  const read = async (f: File | undefined) => {
    if (!f) return
    try { setPending(parseBackup(await f.text())); setNote(undefined) }
    catch (e) { setNote({ ok: false, text: (e as Error).message }) }
    if (file.current) file.current.value = ''
  }
  const doImport = async (how: 'replace' | 'merge') => {
    if (!pending) return
    try { await importBackup(s, s.store, pending, how); location.reload() }
    catch (e) { setNote({ ok: false, text: `Could not import: ${(e as Error).message}` }) }
  }
  const erase = async () => {
    if (!confirm(`Erase all progress on this device (${cards} cards)? This cannot be undone. Export a backup first if you may want it back.`)) return
    await s.store.clear('cards'); await s.store.clear('kv')
    location.reload()
  }

  return (
    <section className="panel settings">
      <h1>Settings</h1>

      <h2>Study</h2>
      <label className="row"><span>My level</span>
        <select value={settings.level ?? 0} onChange={e => void s.setLevel(+e.target.value)}>
          {[0, 5, 4, 3, 2, 1].map(l => <option key={l} value={l}>{l ? `Around ${levelName(l)}` : 'New to Japanese'}</option>)}
        </select>
      </label>
      <p className="muted small">Where the app starts from. Your answers so far are kept, and go on moving the estimate.</p>
      <div className="row"><span>Study</span>
        <span className="checks">
          {KINDS.map(k => (
            <label key={k}><input type="checkbox" checked={settings.on[k] && has[k]} disabled={!has[k]}
              onChange={e => { const on = [...settings.on] as typeof settings.on; on[k] = e.target.checked; void s.set({ on }) }} /> {KINDS_NAME[k]}{!has[k] && k === GRAMMAR && ' (coming)'}</label>
          ))}
        </span>
      </div>
      <label className="row"><span>Type the answers of words I know</span>
        <input type="checkbox" checked={settings.typing} onChange={e => void s.set({ typing: e.target.checked })} />
      </label>
      <p className="muted small">A word whose memory has reached a day is asked by typing its reading (kana or romaji) and its meaning. Switched off, every question is a choice among four.</p>
      <label className="row"><span>New items against review</span>
        <select value={settings.pace} onChange={e => void s.set({ pace: +e.target.value })}>
          {PACES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      </label>
      <label className="row"><span>At least one new item</span>
        <select value={settings.every} onChange={e => void s.set({ every: +e.target.value })}>
          {FLOORS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      </label>
      <p className="muted small">After days away many cards wait. This keeps new material coming while you catch up.</p>

      <h2>Look</h2>
      <label className="row"><span>Theme</span>
        <select value={theme} onChange={e => { const t = e.target.value as Theme; setTheme(t); applyTheme(t) }}>
          <option value="system">As the system</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>

      <h2>Your progress</h2>
      <p className="muted small">
        {cards} cards, kept in this browser only{s.store.lasting ? '' : ' (and not even that: this browser is not storing anything, so progress is lost when the page closes)'}.
        {' '}{s.meta.backup ? `Last backup: ${dayOf(s.meta.backup)}.` : 'No backup yet.'} A backup file is also how progress moves between a phone and a computer.
      </p>
      <div className="buttons">
        <button onClick={() => void doExport()}>Export a backup</button>
        <button onClick={() => file.current?.click()}>Import a backup…</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => void read(e.target.files?.[0])} />
      </div>
      {pending && (
        <div className="confirm">
          <p>This backup of {dayOf(pending.at)} has {Object.keys(pending.cards).length} cards. This device has {cards}.</p>
          <div className="buttons">
            <button onClick={() => void doImport('merge')}>Merge: keep the later answer of each card</button>
            <button className="danger" onClick={() => void doImport('replace')}>Replace this device's progress</button>
            <button onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {note && <p className={note.ok ? 'verdict good' : 'verdict bad'} role="status">{note.text}</p>}
      {(hid > 0 || flagged > 0) && <>
        <p className="muted small">
          {[hid > 0 && `${hid} ${hid === 1 ? 'item is' : 'items are'} hidden and never asked`, flagged > 0 && `${flagged} example ${flagged === 1 ? 'sentence is' : 'sentences are'} flagged and not shown`].filter(Boolean).join('; ')}.
          {' '}Both are kept in a backup.
        </p>
        <div className="buttons"><button onClick={() => { if (confirm('Show every hidden item and flagged sentence again?')) void s.showAll() }}>Show them all again…</button></div>
      </>}
      <div className="buttons"><button className="danger" onClick={() => void erase()}>Erase all progress on this device…</button></div>
    </section>
  )
}
