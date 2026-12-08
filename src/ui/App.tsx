import { useEffect, useState } from 'react'
import { applyUpdate } from '../pwa/update'
import { TABS, route } from './route'

export default function App() {
  const [at, setAt] = useState(() => route(location.hash))
  useEffect(() => {
    const on = () => { applyUpdate(); setAt(route(location.hash)) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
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
        <section className="panel">
          <h1>{at.tab}</h1>
          <p className="muted">This part of the app is being built.</p>
        </section>
      </main>
    </div>
  )
}
