import { useEffect, useState } from 'react'
import type { Kind } from '../core/queue.ts'
import { makeData } from '../data/deck.ts'
import { KEYS, type Key } from '../data/types.ts'
import { loadIndex } from '../data/load.ts'
import { applyUpdate } from '../pwa/update.ts'
import { openStore } from '../store/db.ts'
import { Session } from '../store/session.ts'
import aliases from '../../data/aliases.json'
import { About } from './About.tsx'
import { Browse } from './Browse.tsx'
import { Flashcards } from './Flashcards.tsx'
import { Check, Learn, Starred } from './Learn.tsx'
import { TABS, route } from './route.ts'
import { Settings } from './Settings.tsx'
import { Setup } from './Setup.tsx'
import { Stats } from './Stats.tsx'
import { useSession } from './useSession.ts'

function Ready({ s, tab, rest }: { s: Session; tab: typeof TABS[number]; rest: string }) {
  useSession(s)
  if (tab === 'about') return <About s={s} />
  if (s.settings.level === undefined) return <Setup s={s} />
  if (tab === 'learn') {
    // #learn/check/w/4: a check of what is taken as known of the N4 words
    const check = /^check\/([kwg])\/([1-5])$/.exec(rest)
    if (check) return <Check key={rest} s={s} kind={KEYS.indexOf(check[1] as Key) as Kind} level={+check[2]} />
    // #learn/starred, #learn/starred/g/1: what is starred as questions, all of it or of a kind (a: any) and level (0: any)
    const starred = /^starred(?:\/([kwga])(?:\/([0-5]))?)?$/.exec(rest)
    if (starred) return <Starred key={rest} s={s} kind={!starred[1] || starred[1] === 'a' ? undefined : KEYS.indexOf(starred[1] as Key) as Kind} level={+(starred[2] ?? 0)} />
    return <Learn s={s} />
  }
  // #flashcards: the pile; #flashcards/study: a sitting; #flashcards/suggest: a batch of suggestions
  if (tab === 'flashcards') return <Flashcards key={rest} s={s} rest={rest} />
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
