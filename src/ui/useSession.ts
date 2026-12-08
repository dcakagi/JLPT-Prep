import { useEffect, useState, useSyncExternalStore } from 'react'
import { detail } from '../data/load.ts'
import type { GrammarDetail, KanjiDetail, Key, WordDetail } from '../data/types.ts'
import type { Session } from '../store/session.ts'

/** Shows a session, and shows it again whenever it changes. */
export const useSession = (s: Session) => useSyncExternalStore(s.subscribe, () => s.version)

type Detail = { k: KanjiDetail; w: WordDetail; g: GrammarDetail }
/** The details of an item, once they are read; nothing until then, or when they cannot be (offline, never read). */
export function useDetail<K extends Key>(key: K, row: number): Detail[K] | undefined {
  const [got, setGot] = useState<{ key: Key; row: number; value: Detail[K] }>()
  useEffect(() => {
    let live = true
    detail(key, row).then(value => { if (live) setGot({ key, row, value }) }, () => {})
    return () => { live = false }
  }, [key, row])
  return got && got.key === key && got.row === row ? got.value : undefined
}

/** The details of several items of a kind, each once it is read. */
export function useDetails<K extends Key>(key: K, rows: number[]): (Detail[K] | undefined)[] {
  const want = rows.join(',')
  const [got, setGot] = useState<{ key: Key; want: string; values: (Detail[K] | undefined)[] }>()
  useEffect(() => {
    let live = true
    const list = want ? want.split(',').map(Number) : []
    Promise.all(list.map(row => detail(key, row).catch(() => undefined))).then(values => { if (live) setGot({ key, want, values }) })
    return () => { live = false }
  }, [key, want])
  return got && got.key === key && got.want === want ? got.values : []
}
