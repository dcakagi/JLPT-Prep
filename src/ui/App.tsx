import { useEffect, useState } from 'react'
import { makeData } from '../data/deck.ts'
import { loadIndex } from '../data/load.ts'
import { applyUpdate } from '../pwa/update.ts'
import { openStore } from '../store/db.ts'
import { Session } from '../store/session.ts'
import aliases from '../../data/aliases.json'
import { About } from './About.tsx'
import { Browse } from './Browse.tsx'
import { Learn } from './Learn.tsx'
import { TABS, route } from './route.ts'
import { Settings } from './Settings.tsx'
import { Setup } from './Setup.tsx'
import { Stats } from './Stats.tsx'
import { useSession } from './useSession.ts'

function Ready({ s, tab, rest }: { s: Session; tab: typeof TABS[number]; rest: string }) {
  useSession(s)
  if (tab === 'about') return <About s={s} />
  if (s.settings.level === undefined) return <Setup s={s} />
  if (tab === 'learn') return <Learn s={s} />
  if (tab === 'browse') return <Browse s={s} rest={rest} />
  if (tab === 'stats') return <Stats s={s} />
  return <Settings s={s} />
}

export default function App() {
  const [at, setAt] = useState(() => route(location.hash))
  const [session, setSession] = useState<Session>()
  const [failed, setFailed] = useState<string>()
  useEffect(() => {
    const on = () => { applyUpdate(); setAt(route(location.hash)) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    let live = true
    Promise.all([loadIndex(), openStore()])
      .then(([index, store]) => Session.open(makeData(index), store, aliases as Record<string, string | null>))
      .then(s => { if (live) setSession(s) }, e => { if (live) setFailed(String((e as Error).message ?? e)) })
    return () => { live = false }
  }, [])

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#learn">JLPT Prep</a>
        <nav aria-label="Sections">
          {TABS.map(t => <a key={t} href={`#${t}`} aria-current={at.tab === t ? 'page' : undefined}>{t}</a>)}
        </nav>
      </header>
      <main>
        {session ? <Ready s={session} tab={at.tab} rest={at.rest} />
          : failed ? <section className="panel"><h1>Could not start</h1><p className="verdict bad">{failed}</p><p className="muted">Reload the page. If you are offline and have not opened the app on this device before, connect once so it can keep its data.</p></section>
          : <section className="panel"><p className="muted">Loading…</p></section>}
      </main>
    </div>
  )
}
