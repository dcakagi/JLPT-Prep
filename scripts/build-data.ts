// Builds the study data in data/built from the sources named in data/sources.json.
//
//   npm run data
//
// Run by hand, then look at data/report.md and commit: the sites these files come from change, and a build that
// fetched whatever is there today on every deploy could change or break the app unattended.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHUNK, type Index, type KanjiDetail, type WordDetail } from '../src/data/types.ts'
import { csv, fetchAll, gunzip, untarOne, type Source } from './lib/fetch.ts'
import { frequencies } from './lib/freq.ts'
import type { JMdict, Kanjidic } from './lib/jmdict.ts'
import { buildKanji, shortMeaning, type KanjiCard } from './lib/kanji.ts'
import { wordfreq } from './lib/msgpack.ts'
import { buildWords, type Row, type WordCard, type WordOverrides } from './lib/words.ts'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p: string[]) => path.join(root, ...p)
const LEVELS = [5, 4, 3, 2, 1]

console.log('sources')
const sources = JSON.parse(readFileSync(at('data/sources.json'), 'utf8')) as Record<string, Source>
const lock = fetchAll(sources, at('data/raw'))
const raw = (key: string) => at('data/raw', sources[key].file)

console.log('frequencies')
const freq = frequencies(wordfreq(gunzip(raw('wordfreq'))))

console.log('words')
const jmdict = JSON.parse(untarOne(raw('jmdict'))) as JMdict
const rows: Row[] = LEVELS.flatMap(level => csv(readFileSync(raw(`vocab${level}`), 'utf8'))
  .map(r => ({ seq: r.jmdict_seq, kana: r.kana, kanji: r.kanji, def: r.waller_definition, level })))
const fixes = JSON.parse(readFileSync(at('data/overrides/words.json'), 'utf8')) as WordOverrides
const { cards: words, notes } = buildWords(rows, jmdict.words, freq, fixes)

console.log('kanji')
const kanjidic = JSON.parse(untarOne(raw('kanjidic'))) as Kanjidic
const kanji = buildKanji(kanjidic.characters, JSON.parse(readFileSync(raw('kanjiLevels'), 'utf8')), words, freq)

// --- order, and usefulness on one scale -------------------------------------------------------------------------

/** A kanji never met is taken as rarer than any that is. */
const kanjiFloor = Math.min(...kanji.map(k => k.freq).filter(f => f > 0)) / 2
for (const k of kanji) k.freq ||= kanjiFloor

// rows in order of difficulty: by level, then the more common first; ties by name, so the order is always the same
words.sort((a, b) => b.level - a.level || b.freq - a.freq || (a.id < b.id ? -1 : 1))
kanji.sort((a, b) => b.level - a.level || b.freq - a.freq || (a.ch < b.ch ? -1 : 1))

/** Usefulness on the scale of the words: an item as useful among its kind as a word is among words gets that
 * word's frequency. Kanji frequencies are shares of kanji, not of words, and grammar has none. */
const curve = words.map(w => w.freq).sort((a, b) => b - a)
function onCurve<T>(items: T[], f: (t: T) => number): Map<T, number> {
  const order = [...items].sort((a, b) => f(b) - f(a))
  return new Map(order.map((t, i) => [t, curve[Math.min(curve.length - 1, Math.floor(i / order.length * curve.length))]]))
}
const kanjiUse = onCurve(kanji, k => k.freq)
const u = (f: number) => Math.round(-100 * Math.log10(f))

// --- write ------------------------------------------------------------------------------------------------------

const built = at('data/built')
mkdirSync(built, { recursive: true })
for (const f of readdirSync(built)) if (f.endsWith('.json')) rmSync(path.join(built, f))
const write = (name: string, data: unknown) => writeFileSync(path.join(built, name), JSON.stringify(data))
const two = (n: number) => String(n).padStart(2, '0')

const index: Index = {
  v: 1,
  built: new Date().toISOString().slice(0, 10),
  src: { jmdict: `${jmdict.version} (${jmdict.dictDate})`, kanjidic: `${kanjidic.version} (${kanjidic.dictDate})` },
  k: {
    ch: kanji.map(k => k.ch).join(''), l: kanji.map(k => k.level).join(''), u: kanji.map(k => u(kanjiUse.get(k)!)),
    on: kanji.map(k => k.on.join(',')), kun: kanji.map(k => k.kun.join(',')), g: kanji.map(k => shortMeaning(k.meanings)), sc: kanji.map(k => k.strokes),
  },
  w: {
    id: words.map(w => w.id), f: words.map(w => w.form), r: words.map(w => w.readings.join('|')), g: words.map(w => w.gloss),
    l: words.map(w => w.level).join(''), p: words.map(w => w.pos).join(''), u: words.map(w => u(w.freq)),
  },
  g: { id: [], pat: [], g: [], l: '', u: [], cz: '' },
}
write('index.json', index)

/** A sense's field, register and usage note, in words. That a word is usually written in kana is left out: the
 * card is in kana then, or the kana is given as its reading. */
const note = (tags: string[]) => tags.length ? { n: tags.map(t => jmdict.tags[t] ?? t).join('; ') } : {}
const wordDetail = (w: WordCard): WordDetail => ({
  ...(w.other.length && { a: w.other }),
  ...(!w.readings.length && w.kana.length > 1 && { kn: w.kana }),
  s: w.senses.map(s => ({
    p: s.partOfSpeech.join(','), g: s.gloss.map(g => g.text),
    ...note([...s.field, ...s.misc.filter(t => t !== 'uk'), ...s.info]),
  })),
})
const kanjiDetail = (k: KanjiCard): KanjiDetail => ({ m: k.meanings, ...(k.grade && { gr: k.grade }) })
for (let c = 0; c * CHUNK.w < words.length; c++) write(`w-${two(c)}.json`, words.slice(c * CHUNK.w, (c + 1) * CHUNK.w).map(wordDetail))
for (let c = 0; c * CHUNK.k < kanji.length; c++) write(`k-${two(c)}.json`, kanji.slice(c * CHUNK.k, (c + 1) * CHUNK.k).map(kanjiDetail))

// --- ids: progress is kept by id, so one that disappears must be accounted for -----------------------------------

const ids = [...kanji.map(k => `k:${k.ch}`), ...words.map(w => `w:${w.id}`)].sort()
if (new Set(ids).size !== ids.length) throw new Error(`ids are not unique: ${ids.filter((id, i) => id === ids[i - 1]).slice(0, 5).join(', ')}`)
const idsFile = at('data/ids.txt'), aliasFile = at('data/aliases.json')
const aliases = existsSync(aliasFile) ? JSON.parse(readFileSync(aliasFile, 'utf8')) as Record<string, string | null> : {}
const before = existsSync(idsFile) ? readFileSync(idsFile, 'utf8').split('\n').filter(Boolean) : []
const now = new Set(ids)
const gone = before.filter(id => !now.has(id) && !(id in aliases))
if (gone.length) {
  console.error(`\n${gone.length} ids are gone, and progress kept under them would be lost:\n  ${gone.slice(0, 20).join('\n  ')}`
    + `\nName what each became (or null, if it is dropped on purpose) in data/aliases.json, and build again.`)
  process.exit(1)
}
writeFileSync(idsFile, ids.join('\n') + '\n')
writeFileSync(at('data/lock.json'), JSON.stringify(lock, null, 2) + '\n')

// --- report -----------------------------------------------------------------------------------------------------

const count = <T>(items: T[], level: (t: T) => number) => LEVELS.map(l => items.filter(t => level(t) === l).length)
const row = (name: string, counts: number[]) => `| ${name} | ${counts.join(' | ')} | ${counts.reduce((a, b) => a + b, 0)} |`
const kb = (name: string) => (readFileSync(path.join(built, name)).length / 1024).toFixed(0)
const files = readdirSync(built).filter(f => f.endsWith('.json')).sort()
const total = files.reduce((a, f) => a + readFileSync(path.join(built, f)).length, 0)
const sample = (l: number, n: number) => words.filter(w => w.level === l).filter((_, i, all) => i % Math.ceil(all.length / n) === 0)
const forms = new Map<string, number>()
for (const w of words) forms.set(w.form, (forms.get(w.form) ?? 0) + 1)
const sameForm = [...forms.values()].filter(n => n > 1).length
const report = `# Data report

Built ${index.built} from JMdict ${index.src.jmdict} and KANJIDIC2 ${index.src.kanjidic}.

## Items per level

| | N5 | N4 | N3 | N2 | N1 | all |
|---|---|---|---|---|---|---|
${row('Kanji', count(kanji, k => k.level))}
${row('Words', count(words, w => w.level))}
${row('Words asked in kana (meaning only)', count(words.filter(w => !w.readings.length), w => w.level))}

Kanji: ${kanji.filter(k => k.joyo).length} jōyō and ${kanji.filter(k => !k.joyo).length} others that word cards are written with.
Level from the kanji list for ${kanji.filter(k => k.from === 'list').length}, from the easiest word for ${kanji.filter(k => k.from === 'word').length},
from the pre-2010 list for ${kanji.filter(k => k.from === 'old list').length}, none (taken as N1) for ${kanji.filter(k => k.from === 'none').length}.

Kanji with a level from their words, not from the list: ${kanji.filter(k => k.from === 'word').map(k => `${k.ch} N${k.level}`).join(' ')}

## Word lists

- ${rows.length} rows in the lists, ${words.length} cards. ${notes.merged} rows merged into a card of the same word.
- ${notes.noSeq.length} rows without a JMdict entry number, left out: ${notes.noSeq.map(r => `${r.kanji || r.kana} (N${r.level})`).join(', ')}
- ${notes.noEntry.length} rows whose entry number is not in JMdict, left out: ${notes.noEntry.map(r => `${r.kanji || r.kana} ${r.seq}`).join(', ')}
- ${notes.reading.length} cards whose listed reading JMdict does not give for the spelling (JMdict's readings are used):
${notes.reading.map(r => `  - ${r}`).join('\n')}
- ${notes.moved.length} rows whose entry no longer has their spelling, moved to the entry that has: ${notes.moved.join('; ')}
- ${notes.rare.length} rows in a spelling JMdict marks as rare, asked as usually written: ${notes.rare.join(', ')}
- ${notes.inKanji.length} words JMdict marks as usually written in kana, asked in kanji as they are written so at least ${0.3} times as often as in kana: ${notes.inKanji.join(' ')}
- ${notes.dropped.length} cards left out, by hand (data/overrides/words.json) or as never met in the frequency list: ${notes.dropped.join('; ')}
- Words written the same and asked on different cards: ${sameForm} spellings

## Samples

| Level | Form | Readings | Gloss | Part of speech | −log10 frequency |
|---|---|---|---|---|---|
${LEVELS.flatMap(l => sample(l, 8).map(w => `| N${l} | ${w.form} | ${w.readings.join(' / ')} | ${w.gloss} | ${w.pos} (${w.tags.join(',')}) | ${(u(w.freq) / 100).toFixed(2)} |`)).join('\n')}

## Files

${files.length} files, ${(total / 1024 / 1024).toFixed(2)} MB in all. index.json: ${kb('index.json')} KB.
`
writeFileSync(at('data/report.md'), report)
console.log(`\n${kanji.length} kanji, ${words.length} words → ${files.length} files, ${(total / 1024 / 1024).toFixed(2)} MB. See data/report.md`)
