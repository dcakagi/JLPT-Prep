// The shapes of jmdict-simplified's JSON (https://github.com/scriptin/jmdict-simplified), as far as they are used.

export type JKanji = { common: boolean; text: string; tags: string[] }
export type JKana = { common: boolean; text: string; tags: string[]; appliesToKanji: string[] }
export type JExample = { source: { type: string; value: string }; text: string; sentences: { lang: string; text: string }[] }
export type JSense = {
  partOfSpeech: string[]; appliesToKanji: string[]; appliesToKana: string[]
  field: string[]; dialect: string[]; misc: string[]; info: string[]
  gloss: { lang: string; type: string | null; text: string }[]
  examples?: JExample[]
}
export type JWord = { id: string; kanji: JKanji[]; kana: JKana[]; sense: JSense[] }
export type JMdict = { version: string; dictDate: string; tags: Record<string, string>; words: JWord[] }

export type KChar = {
  literal: string
  misc: { grade: number | null; strokeCounts: number[]; frequency: number | null; jlptLevel: number | null }
  readingMeaning: { groups: { readings: { type: string; value: string }[]; meanings: { lang: string; value: string }[] }[]; nanori: string[] } | null
}
export type Kanjidic = { version: string; dictDate: string; characters: KChar[] }

/** Forms not to show or to ask for: rare, outdated, irregular, or there for search only. */
const ODD = new Set(['rK', 'oK', 'iK', 'sK', 'rk', 'ok', 'ik', 'sk'])
export const odd = (tags: string[]) => tags.some(t => ODD.has(t))

/** Whether a sense, or a reading, applies to a written form. */
export const appliesTo = (list: string[], form: string) => list.includes('*') || list.includes(form)
