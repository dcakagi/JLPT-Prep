// The shapes of the study data in data/built, written by scripts/build-data.ts and read by the app.

/** How many items one file of details holds, per kind. Row r of a kind is entry r % size of file floor(r / size). */
export const CHUNK = { k: 100, w: 250, g: 100 } as const

/** The index: all the app needs to choose a question and to ask it, for every item, as columns.
 * Within a kind the rows are in order of difficulty: by JLPT level, N5 first, then the more common first. So a
 * row's number is its difficulty rank, and an item's place never needs to be written down.
 * l: the level of each row, one digit each. u: how useful each row is, as −100 log10 of a share of text. */
export type Index = {
  v: 1
  built: string
  src: Record<string, string>
  k: KanjiIndex
  w: WordIndex
  g: GrammarIndex
}

/** ch: the kanji, one per row. on, kun: readings, comma-separated, kun as KANJIDIC writes them (あ.う).
 * g: the main meanings; sc: strokes. */
export type KanjiIndex = { ch: string; l: string; u: number[]; on: string[]; kun: string[]; g: string[]; sc: number[] }

/** id: JMdict's entry number, and after a colon the kanji of the spelling where an entry has several.
 * f: the form asked. r: the readings accepted, separated by |, the main one first; empty where the form asked is
 * kana. g: a short gloss. p: part of speech, one letter per row (n noun, v verb, i い-adjective, a な-adjective,
 * d adverb, x other). */
export type WordIndex = { id: string[]; f: string[]; r: string[]; g: string[]; l: string; p: string; u: number[] }

/** id: level and pattern (4:Verb ている). pat: the pattern as shown. g: a short meaning. cz: 1 where a row has sentences to
 * fill in, one digit per row. */
export type GrammarIndex = { id: string[]; pat: string[]; g: string[]; l: string; u: number[]; cz: string }

/** An example sentence: Japanese with furigana in brackets as Tatoeba writes it (すぐに[戻|もど]ります。), English,
 * where it is from (a Tatoeba sentence number, or a name), and where the item is in the Japanese without its
 * furigana (from, to), if known. A grammar pattern of several pieces (あまり…ない) has a from and a to for each. */
export type Sentence = [ja: string, en: string, src: number | string, from?: number, to?: number, ...more: number[]]

/** a: other ways it is written. kn: all its readings, for a word asked in kana. s: its senses, each with JMdict's
 * part-of-speech tags, its glosses and a note. */
export type WordDetail = { a?: string[]; kn?: string[]; s: { p: string; g: string[]; n?: string }[]; ex?: Sentence[] }

/** m: all meanings. gr: school grade (8: taught in secondary school; none: not a jōyō kanji).
 * st: strokes in the order written, as SVG paths in a 109 × 109 box. parts: what it is made of, each with what
 * that means where it is known. Its example sentences are those of the words it is in. */
export type KanjiDetail = { m: string[]; gr?: number; st?: string[]; parts?: [part: string, means: string][] }

/** What is offered for a blank in place of the pattern taken out: another pattern, by its row; with the form it
 * is shown in where that is not as its title has it. A sentence has に限る as に限って, and then every choice is
 * in that form: にすぎなくて, かねて. */
export type Offer = number | [row: number, as: string]

/** short, long: explanations. form: how it is formed. ex: real sentences, the pattern marked in each with the
 * endings it has there; hx: examples written for the lesson, with a machine's furigana: given where there are few
 * real ones. cf: where the pattern is asked by filling it in (cz), for each real sentence what to offer in its
 * place, the likeliest to be taken for it first; or null, where the sentence is not one to ask with. */
export type GrammarDetail = { short: string; long?: string; form?: string; ex?: Sentence[]; hx?: Sentence[]; cf?: (Offer[] | null)[] }

export const KEYS = ['k', 'w', 'g'] as const
export type Key = typeof KEYS[number]
/** An item's name wherever it is kept: k:幕, w:1198180:会, g:1:Noun をよそに. */
export const itemId = (key: Key, id: string) => `${key}:${id}`
