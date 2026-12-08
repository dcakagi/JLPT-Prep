// Words for what the app shows.
import { GRAMMAR, KANJI, type Kind } from '../core/queue.ts'

export const KIND_NAME = ['Kanji', 'Word', 'Grammar'] as const
export const kindName = (k: Kind) => KIND_NAME[k]
export const KINDS_NAME = ['Kanji', 'Words', 'Grammar'] as const
export const levelName = (l: number) => l ? `N${l}` : 'Beginner'
/** How an item stands with the learner (queue.ts, standing), in words. */
export const STANDING_NAME = { new: 'New', learning: 'Learning', known: 'Known', assumed: 'Taken as known' } as const
export { GRAMMAR, KANJI }

/** A wait, in days, in words: "a few minutes", "about 3 hours", "about 9 days", "about 2 years". */
export function wait(days: number): string {
  const about = (n: number, unit: string) => `about ${Math.round(n)} ${unit}${Math.round(n) === 1 ? '' : 's'}`
  if (days < 20 / 1440) return 'a few minutes'
  if (days < 1 / 24) return `about ${Math.round(days * 144) * 10} minutes`
  if (days < 1) return about(days * 24, 'hour')
  if (days < 60) return about(days, 'day')
  if (days < 700) return about(days / 30.4, 'month')
  return about(days / 365, 'year')
}

const POS: Record<string, string> = {
  n: 'noun', pn: 'pronoun', vs: 'する verb', 'vs-i': 'する verb', 'vs-s': 'する verb', vt: 'transitive', vi: 'intransitive',
  v1: 'ichidan verb', 'v1-s': 'ichidan verb', vk: 'verb (来る)', vz: 'ichidan verb (ずる)', 'adj-i': 'い-adjective', 'adj-ix': 'い-adjective',
  'adj-na': 'な-adjective', 'adj-no': 'の-adjective', 'adj-pn': 'pre-noun adjectival', 'adj-t': 'たる-adjective', 'adj-f': 'noun as adjective',
  adv: 'adverb', 'adv-to': 'adverb with と', exp: 'expression', prt: 'particle', conj: 'conjunction', int: 'interjection',
  suf: 'suffix', pref: 'prefix', 'n-suf': 'noun suffix', 'n-pref': 'noun prefix', ctr: 'counter', num: 'numeral', aux: 'auxiliary',
  'aux-v': 'auxiliary verb', 'aux-adj': 'auxiliary adjective', cop: 'copula', unc: '',
}
/** JMdict's part-of-speech tags in words: "v5k,vt" is "godan verb, transitive". */
export function posLabel(tags: string): string {
  const out = tags.split(',').filter(Boolean).map(t => POS[t] ?? (t.startsWith('v5') ? 'godan verb' : t)).filter(Boolean)
  return [...new Set(out)].join(', ')
}
/** One letter of the index as a word, to tell apart words written the same. */
export const POS_CLASS: Record<string, string> = { n: 'noun', v: 'verb', i: 'adjective', a: 'adjective', d: 'adverb', x: 'particle or other' }
