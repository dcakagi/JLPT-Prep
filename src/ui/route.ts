export const TABS = ['learn', 'flashcards', 'browse', 'stats', 'settings', 'about'] as const
export type Tab = typeof TABS[number]

/** The tab and what follows it in the hash: `#browse/w/1` is the tab `browse` with the rest `w/1`. */
export function route(hash: string): { tab: Tab; rest: string } {
  let path = hash.replace(/^#\/?/, '')
  try { path = decodeURIComponent(path) } catch { /* a stray %, taken as written */ }
  const [head, ...rest] = path.split('/')
  return { tab: (TABS as readonly string[]).includes(head) ? head as Tab : 'learn', rest: rest.join('/') }
}
