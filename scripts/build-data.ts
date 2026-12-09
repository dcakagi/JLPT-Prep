// Builds the study data in data/built from the sources named in data/sources.json.
//
//   npm run data
//
// Run by hand, then look at data/report.md and commit: the sites these files come from change, and a build that
// fetched whatever is there today on every deploy could change or break the app unattended.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHUNK, type GrammarDetail, type Index, type KanjiDetail, type Sentence, type WordDetail } from '../src/data/types.ts'
import { bare } from '../src/quiz/cloze.ts'
import { csv, fetchAll, gunzip, untarOne, type Source } from './lib/fetch.ts'
import { frequencies } from './lib/freq.ts'
import { confusable, learn, patterns, search, type GrammarOverrides, type Morph, type Pattern, type Point } from './lib/grammar.ts'
import type { JMdict, Kanjidic } from './lib/jmdict.ts'
import { buildKanji, shortMeaning, type KanjiCard } from './lib/kanji.ts'
import { loadKyoto } from './lib/kyoto.ts'
import { readKanjiVG } from './lib/kanjivg.ts'
import { wordfreq } from './lib/msgpack.ts'
import { entryCounts, loadTatoeba, pickExamples, plain } from './lib/tatoeba.ts'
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

console.log('dictionary')
const jmdict = JSON.parse(untarOne(raw('jmdict'))) as JMdict

console.log('words')
const rows: Row[] = LEVELS.flatMap(level => csv(readFileSync(raw(`vocab${level}`), 'utf8'))
  .map(r => ({ seq: r.jmdict_seq, kana: r.kana, kanji: r.kanji, def: r.waller_definition, level })))
const fixes = JSON.parse(readFileSync(at('data/overrides/words.json'), 'utf8')) as WordOverrides
const sents = loadTatoeba({ index: raw('tatoebaIndex'), jpn: raw('tatoebaJpn'), eng: raw('tatoebaEng'), links: raw('tatoebaLinks'), furigana: raw('tatoebaFurigana') }, jmdict.words, new Set(rows.map(r => r.seq)))
const counts = entryCounts(sents)
const { cards: words, notes } = buildWords(rows, jmdict.words, freq, fixes, counts)

console.log('kanji')
const kanjidic = JSON.parse(untarOne(raw('kanjidic'))) as Kanjidic
const kanji = buildKanji(kanjidic.characters, JSON.parse(readFileSync(raw('kanjiLevels'), 'utf8')), words, freq)

console.log('examples, strokes')
// the sentences JMdict itself gives for an entry: chosen by its editors as examples of a sense
const curated = new Map<string, Set<number>>()
for (const w of jmdict.words) for (const sense of w.sense) for (const ex of sense.examples ?? []) {
  if (ex.source.type !== 'tatoeba') continue
  const ids = curated.get(w.id) ?? new Set()
  curated.set(w.id, ids.add(+ex.source.value))
}
const { examples, notes: exNotes } = pickExamples(words, sents, curated)
const drawn = readKanjiVG(gunzip(raw('kanjivg')).toString('utf8'), new Set(kanji.map(k => k.ch)))
const means = new Map(kanjidic.characters.map(c => [c.literal, c.readingMeaning?.groups.flatMap(g => g.meanings).find(m => m.lang === 'en')?.value ?? '']))

console.log('grammar')
// kuromoji, with the dictionary it ships: cuts a sentence into words and says what part of speech each is
const tokenizer = await (createRequire(import.meta.url)('kuromojin') as { getTokenizer(): Promise<{ tokenize(text: string): Morph[] }> }).getTokenizer()
const tokenise = (text: string) => tokenizer.tokenize(text)
const lessons = LEVELS.flatMap(level => (JSON.parse(readFileSync(raw(`grammar${level}`), 'utf8')) as Point[]).map(point => ({ level, point })))
const grammarFixes = JSON.parse(readFileSync(at('data/overrides/grammar.json'), 'utf8')) as GrammarOverrides
const grammar = patterns(lessons, grammarFixes)
const unknownFix = Object.keys(grammarFixes).filter(id => !grammar.some(p => p.id === id))
if (unknownFix.length) throw new Error(`data/overrides/grammar.json names patterns that are not there: ${unknownFix.join(', ')}`)
learn(grammar, tokenise, grammarFixes)
const listedAt = new Map<string, number>()      // the easiest level a dictionary entry is listed at
for (const w of words) listedAt.set(w.seq, Math.max(listedAt.get(w.seq) ?? 0, w.level))
// where Tatoeba has too few sentences of a pattern, the written prose of the Kyoto corpus is looked in as well
const formLevel = new Map<string, number>()     // the easiest level a word is listed at, by how it is written
for (const w of words) for (const f of [w.form, ...w.other]) formLevel.set(f, Math.max(formLevel.get(f) ?? 0, w.level))
const prose = loadKyoto(raw('kyoto'))
search(grammar, sents, tokenise, listedAt, grammarFixes, { sents: prose, level: f => formLevel.get(f) })
const fromKyoto = (ex: Sentence) => typeof ex[2] === 'string' && ex[2].startsWith('kyoto:')

// --- order, and usefulness on one scale -------------------------------------------------------------------------

/** A kanji never met is taken as rarer than any that is. */
const kanjiFloor = Math.min(...kanji.map(k => k.freq).filter(f => f > 0)) / 2
for (const k of kanji) k.freq ||= kanjiFloor

// rows in order of difficulty: by level, then the more common first; ties by name, so the order is always the same
words.sort((a, b) => b.level - a.level || b.freq - a.freq || (a.id < b.id ? -1 : 1))
kanji.sort((a, b) => b.level - a.level || b.freq - a.freq || (a.ch < b.ch ? -1 : 1))
// grammar: the more often met in the sentences first; a pattern that could not be looked for comes after those that could
grammar.sort((a, b) => b.level - a.level || b.count - a.count || (a.id < b.id ? -1 : 1))

/** Usefulness on the scale of the words: an item as useful among its kind as a word is among words gets that
 * word's frequency. Kanji frequencies are shares of kanji, not of words, and grammar has none. */
const curve = words.map(w => w.freq).sort((a, b) => b - a)
function onCurve<T>(items: T[], f: (t: T) => number): Map<T, number> {
  const order = [...items].sort((a, b) => f(b) - f(a))
  return new Map(order.map((t, i) => [t, curve[Math.min(curve.length - 1, Math.floor(i / order.length * curve.length))]]))
}
const kanjiUse = onCurve(kanji, k => k.freq)
const grammarUse = onCurve(grammar, p => p.count)
const u = (f: number) => Math.round(-100 * Math.log10(f))

// --- write ------------------------------------------------------------------------------------------------------

const built = at('data/built')
mkdirSync(built, { recursive: true })
for (const f of readdirSync(built)) if (f.endsWith('.json')) rmSync(path.join(built, f))
const write = (name: string, data: unknown) => writeFileSync(path.join(built, name), JSON.stringify(data))
const two = (n: number) => String(n).padStart(2, '0')

/** With this many real sentences a pattern needs none written for a lesson; and with this many it can be asked
 * with, it is asked by filling one in. */
const REAL = 3
// what to offer in a pattern's place where it is blanked out of a sentence: rows, so only now that the order is set
const offered = confusable(grammar)
const asked = (row: number) => offered[row].filter(o => o !== null).length >= REAL
const index: Index = {
  v: 1,
  built: new Date().toISOString().slice(0, 10),
  src: {
    jmdict: `${jmdict.version} (${jmdict.dictDate})`, kanjidic: `${kanjidic.version} (${kanjidic.dictDate})`,
    tatoeba: sources.tatoebaIndex.file.slice(8, 18), kanjivg: sources.kanjivg.file.slice(8, 16), hanabira: sources.grammar5.file.slice(9, 17),
    kyoto: /_(\d[\d.]*\d)\./.exec(sources.kyoto.file)?.[1] ?? '',
  },
  k: {
    ch: kanji.map(k => k.ch).join(''), l: kanji.map(k => k.level).join(''), u: kanji.map(k => u(kanjiUse.get(k)!)),
    on: kanji.map(k => k.on.join(',')), kun: kanji.map(k => k.kun.join(',')), g: kanji.map(k => shortMeaning(k.meanings)), sc: kanji.map(k => k.strokes),
  },
  w: {
    id: words.map(w => w.id), f: words.map(w => w.form), r: words.map(w => w.readings.join('|')), g: words.map(w => w.gloss),
    l: words.map(w => w.level).join(''), p: words.map(w => w.pos).join(''), u: words.map(w => u(w.freq)),
  },
  g: {
    id: grammar.map(p => p.id), pat: grammar.map(p => p.pat), g: grammar.map(p => p.gloss), l: grammar.map(p => p.level).join(''),
    u: grammar.map(p => u(grammarUse.get(p)!)), cz: grammar.map((_, row) => asked(row) ? 1 : 0).join(''),
  },
}
write('index.json', index)

/** A sense's field, register and usage note, in words. That a word is usually written in kana is left out: the
 * card is in kana then, or the kana is given as its reading. */
const note = (tags: string[]) => tags.length ? { n: tags.map(t => jmdict.tags[t] ?? t).join('; ') } : {}
const wordDetail = (w: WordCard): WordDetail => ({
  ...(w.other.length && { a: w.other }),
  ...(!w.readings.length && w.kana.length > 1 && { kn: w.kana }),
  ...(examples.has(w.id) && { ex: examples.get(w.id) }),
  s: w.senses.map(s => ({
    p: s.partOfSpeech.join(','), g: s.gloss.map(g => g.text),
    ...note([...s.field, ...s.misc.filter(t => t !== 'uk'), ...s.info]),
  })),
})
const kanjiDetail = (k: KanjiCard): KanjiDetail => {
  const d = drawn.get(k.ch)
  return {
    m: k.meanings, ...(k.grade && { gr: k.grade }),
    ...(d && { st: d.strokes }), ...(d?.parts.length && { parts: d.parts.map(p => [p, means.get(p) ?? '']) }),
  }
}
for (let c = 0; c * CHUNK.w < words.length; c++) write(`w-${two(c)}.json`, words.slice(c * CHUNK.w, (c + 1) * CHUNK.w).map(wordDetail))
const text = (t?: string) => t?.trim() || undefined
const grammarDetail = (p: Pattern, row: number): GrammarDetail => ({
  short: p.point.short_explanation.trim(), ...(text(p.point.long_explanation) && { long: text(p.point.long_explanation) }),
  ...(text(p.point.formation) && { form: text(p.point.formation) }),
  ...(p.ex.length && { ex: p.ex }), ...(p.ex.length < REAL && p.hx.length && { hx: p.hx }),
  ...(asked(row) && { cf: offered[row] }),
})
for (let c = 0; c * CHUNK.g < grammar.length; c++) write(`g-${two(c)}.json`, grammar.slice(c * CHUNK.g, (c + 1) * CHUNK.g).map((p, j) => grammarDetail(p, c * CHUNK.g + j)))
for (let c = 0; c * CHUNK.k < kanji.length; c++) write(`k-${two(c)}.json`, kanji.slice(c * CHUNK.k, (c + 1) * CHUNK.k).map(kanjiDetail))

// --- ids: progress is kept by id, so one that disappears must be accounted for -----------------------------------

const ids = [...kanji.map(k => `k:${k.ch}`), ...words.map(w => `w:${w.id}`), ...grammar.map(p => `g:${p.id}`)].sort()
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
/** A sentence with the places marked in it in bold. */
/** A choice for a blank, as it is shown. */
const shownAs = (o: number | [number, string]) => typeof o === 'number' ? bare(grammar[o].pat) : o[1]
/** Every sentence a pattern has, as a blank: what is taken out, and what is offered; own: not as the title has it. */
const blanks = grammar.flatMap((p, r) => !p.search ? [] : p.ex.flatMap((ex, j) => {
  const [ja, , , ...marks] = ex, text = plain(ja)
  if (marks.length < 2) return []
  const cut: string[] = []
  let gapped = text
  for (let k = marks.length - 2; k >= 0; k -= 2) { cut.unshift(text.slice(marks[k]!, marks[k + 1])); gapped = gapped.slice(0, marks[k]) + '＿＿' + gapped.slice(marks[k + 1]) }
  const right = cut.join('～')
  return [{ p, ex, right, gapped, offers: offered[r][j], own: !bare(p.pat).split(' / ').includes(right) }]
}))
/** About n of a list, evenly through it. */
const every = <T>(list: T[], n: number) => list.filter((_, i) => i % Math.max(1, Math.ceil(list.length / n)) === 0)
const bold = ([ja, , , ...marks]: Sentence) => {
  const t = plain(ja)
  let out = '', done = 0
  for (let j = 0; j + 1 < marks.length; j += 2) { out += `${t.slice(done, marks[j])}**${t.slice(marks[j], marks[j + 1])}**`; done = marks[j + 1]! }
  return out + t.slice(done)
}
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
- ${notes.swapped.length} pairs of words written the same in kana whose levels the lists have the wrong way round, by the example sentences: ${notes.swapped.join('; ')}
- ${notes.rare.length} rows in a spelling JMdict marks as rare, asked as usually written: ${notes.rare.join(', ')}
- ${notes.inKanji.length} words JMdict marks as usually written in kana, asked in kanji as they are written so at least ${0.3} times as often as in kana: ${notes.inKanji.join(' ')}
- ${notes.dropped.length} cards left out, by hand (data/overrides/words.json) or as never met in the frequency list: ${notes.dropped.join('; ')}
- Words written the same and asked on different cards: ${sameForm} spellings
- ${notes.capped.length} short words in hiragana or of one kanji taken as rarer than their spelling is, by how few example sentences have them: ${notes.capped.slice(0, 60).join('; ')}${notes.capped.length > 60 ? ' …' : ''}

## Example sentences

From Tatoeba: ${sents.filter(x => x.indexed).length} Japanese sentences with an English translation in its index of sentences by
dictionary word, and ${sents.filter(x => !x.indexed).length} others; ${sents.filter(x => x.reviewed).length} with furigana checked by a person. A word's sentences are those
the index gives it. ${exNotes.searched.length} words the index has no sentence for have theirs from a search of the text, by spelling and
furigana: ${exNotes.searched.slice().sort((a, b) => b.freq - a.freq).slice(0, 60).map(w => w.form).join(' ')}${exNotes.searched.length > 60 ? ' …' : ''}

| | N5 | N4 | N3 | N2 | N1 | all |
|---|---|---|---|---|---|---|
${row('Words with sentences', LEVELS.map(l => exNotes.perLevel[l]?.[0] ?? 0))}
${row('Words without', LEVELS.map(l => (exNotes.perLevel[l]?.[1] ?? 0) - (exNotes.perLevel[l]?.[0] ?? 0)))}

${exNotes.kept} sentences kept, ${(exNotes.kept / (words.length - exNotes.none.length)).toFixed(1)} a word that has any; ${Math.round(100 * exNotes.reviewed / exNotes.kept)}% with checked furigana.

Words without a sentence: ${exNotes.none.slice().sort((a, b) => b.freq - a.freq).slice(0, 150).map(w => w.form).join(' ')}${exNotes.none.length > 150 ? ' …' : ''}

| Level | Word | Sentence | Translation |
|---|---|---|---|
${LEVELS.flatMap(l => sample(l, 6).filter(w => examples.has(w.id)).map(w => { const [ja, en, , from, to] = examples.get(w.id)![0]; const text = plain(ja); return `| N${l} | ${w.form} | ${from === undefined ? text : `${text.slice(0, from)}**${text.slice(from, to)}**${text.slice(to)}`} | ${en} |` })).join('\n')}

## Grammar

${lessons.length} lessons from hanabira.org, ${grammar.length} patterns: ${lessons.length - grammar.length} lessons name a pattern an easier lesson has, and are left to it.
A pattern is looked for in real sentences if it is found in at least three in five of its own lessons' examples and
is long enough to tell from other uses: in Tatoeba's first, and where those have fewer than five, in the ${prose.length}
sentences of the Kyoto corpus (Wikipedia articles translated by NICT) that can stand by themselves. With ${REAL} real
sentences or more it shows those; with fewer, also the examples written for its lesson.

| | N5 | N4 | N3 | N2 | N1 | all |
|---|---|---|---|---|---|---|
${row('Patterns', count(grammar, p => p.level))}
${row('Looked for', count(grammar.filter(p => p.search), p => p.level))}
${row('With 5 real sentences', count(grammar.filter(p => p.ex.length >= 5), p => p.level))}
${row(`With ${REAL} or 4`, count(grammar.filter(p => p.ex.length >= REAL && p.ex.length < 5), p => p.level))}
${row(`With 1 to ${REAL - 1}`, count(grammar.filter(p => p.ex.length > 0 && p.ex.length < REAL), p => p.level))}
${row('Looked for, none found', count(grammar.filter(p => p.search && !p.ex.length), p => p.level))}
${row('Not looked for', count(grammar.filter(p => !p.search), p => p.level))}
${row('With a sentence from the Kyoto corpus', count(grammar.filter(p => p.ex.some(fromKyoto)), p => p.level))}
${row(`With ${REAL} or more only for those`, count(grammar.filter(p => p.ex.length >= REAL && p.ex.filter(ex => !fromKyoto(ex)).length < REAL), p => p.level))}
${row('Sentences from Tatoeba', LEVELS.map(l => grammar.filter(p => p.level === l).reduce((a, p) => a + p.ex.filter(ex => !fromKyoto(ex)).length, 0)))}
${row('Sentences from the Kyoto corpus', LEVELS.map(l => grammar.filter(p => p.level === l).reduce((a, p) => a + p.ex.filter(fromKyoto).length, 0)))}

Lessons left to an easier one: ${grammar.filter(p => p.others.length).map(p => `${p.pat} (N${p.level}; also N${p.others.map(o => o.level).join(', N')})`).join('; ')}

Not looked for:

${grammar.filter(p => !p.search).map(p => `- N${p.level} ${p.pat}: ${p.why}`).join('\n')}

Every pattern looked for, with how many of Tatoeba's sentences have it (and of the Kyoto corpus, where that was
looked in) and the best one. To mend one, see data/overrides/grammar.json.
Offered in its place: where a pattern has the ${REAL} sentences to be asked by filling it in, what may be offered as
the wrong choices for the first of them, the likeliest first, each in the form the pattern has in that sentence.

| Level | Pattern | Meaning | Sentences | The best | From | Offered in its place |
|---|---|---|---|---|---|---|
${grammar.map((p, row) => !p.search ? '' : `| N${p.level} | ${p.pat} | ${p.gloss.replace(/\|/g, '/')} | ${p.count}${p.also ? ` + ${p.also}` : ''} | ${p.ex.length ? bold(p.ex[0]) : ''} | ${p.ex.map(ex => fromKyoto(ex) ? 'K' : ex[2]).join(' ')} | ${asked(row) ? (offered[row].find(o => o !== null) ?? []).map(shownAs).join('、') : ''} |\n`).join('')}

### The forms patterns are asked in

A sentence seldom has a pattern as its title does. Asked by a blank, the pattern is taken out with its endings
(に限って, ざるを得ませんでした), and each wrong choice is given the same endings (scripts/lib/inflect.ts). A sentence
whose form cannot be given to three others is not asked with.

| | ${LEVELS.map(l => `N${l}`).join(' | ')} | all |
|---|---|---|---|---|---|---|
${row('Patterns asked by filling in', count(grammar.filter((_, r) => asked(r)), p => p.level))}
${row('Sentences they are asked with', LEVELS.map(l => blanks.filter(b => b.p.level === l && b.offers).length))}
${row('Of those, in a form of their own', LEVELS.map(l => blanks.filter(b => b.p.level === l && b.offers && b.own).length))}
${row('Sentences not asked with', LEVELS.map(l => blanks.filter(b => b.p.level === l && !b.offers).length))}

In a form of their own, a sample to read through: the sentence, what was taken out, and what is offered with it.

| Level | Pattern | Sentence | Taken out | Offered in its place |
|---|---|---|---|---|
${every(blanks.filter(b => b.offers && b.own), 150).map(b => `| N${b.p.level} | ${b.p.pat} | ${b.gapped} | ${b.right} | ${b.offers!.slice(0, 6).map(shownAs).join('、')} |`).join('\n')}

Not asked with:

| Level | Pattern | Sentence |
|---|---|---|
${blanks.filter(b => !b.offers).map(b => `| N${b.p.level} | ${b.p.pat} | ${bold(b.ex)} |`).join('\n')}


The sentences kept from the Kyoto corpus, to read through: their furigana is a machine's, and the pattern is found
by form, not by sense.

| Level | Pattern | Sentence | Translation | Article |
|---|---|---|---|---|
${grammar.flatMap(p => p.ex.filter(fromKyoto).map(ex => `| N${p.level} | ${p.pat} | ${bold(ex)} | ${ex[1].replace(/\|/g, '/')} | ${String(ex[2]).slice(6)} |`)).join('\n')}

## Strokes

${kanji.filter(k => drawn.has(k.ch)).length} of ${kanji.length} kanji have stroke order from KanjiVG. Without: ${kanji.filter(k => !drawn.has(k.ch)).map(k => k.ch).join(' ') || 'none'}

## Samples

| Level | Form | Readings | Gloss | Part of speech | −log10 frequency |
|---|---|---|---|---|---|
${LEVELS.flatMap(l => sample(l, 8).map(w => `| N${l} | ${w.form} | ${w.readings.join(' / ')} | ${w.gloss} | ${w.pos} (${w.tags.join(',')}) | ${(u(w.freq) / 100).toFixed(2)} |`)).join('\n')}

## Files

${files.length} files, ${(total / 1024 / 1024).toFixed(2)} MB in all. index.json: ${kb('index.json')} KB.
`
writeFileSync(at('data/report.md'), report)
console.log(`\n${kanji.length} kanji, ${words.length} words, ${grammar.length} grammar patterns → ${files.length} files, ${(total / 1024 / 1024).toFixed(2)} MB. See data/report.md`)
