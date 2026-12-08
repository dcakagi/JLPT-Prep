// Reading the study data in the browser. The files are part of the build, under names that change with their
// contents, so a new version of the data is never mixed with an old one, and all of it is kept for offline use.
import { CHUNK, type GrammarDetail, type Index, type KanjiDetail, type Key, type WordDetail } from './types.ts'

const urls = import.meta.glob('/data/built/*.json', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const get = async <T>(name: string): Promise<T> => {
  const url = urls[`/data/built/${name}`]
  if (!url) throw new Error(`no data file ${name}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${name}: ${res.status}`)
  return res.json() as Promise<T>
}

export const loadIndex = () => get<Index>('index.json')

type Detail = { k: KanjiDetail; w: WordDetail; g: GrammarDetail }
const KEPT = 12
const files = new Map<string, Promise<unknown[]>>()

/** The details of one item: from its file, which is read once and kept while it is among the last few used. */
export function detail<K extends Key>(key: K, row: number): Promise<Detail[K]> {
  const name = `${key}-${String(Math.floor(row / CHUNK[key])).padStart(2, '0')}.json`
  let file = files.get(name)
  files.delete(name)
  if (!file) {
    file = get<unknown[]>(name)
    file.catch(() => files.delete(name))    // offline before it was ever read: try again next time
  }
  files.set(name, file)
  if (files.size > KEPT) files.delete(files.keys().next().value!)
  return file.then(items => items[row % CHUNK[key]] as Detail[K])
}
