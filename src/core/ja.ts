// Japanese text: which characters are kanji, and kana of one kind as the other.

/** A kanji: a CJK ideograph. The repeat mark 々 is not one (it has no card), though it is written among them. */
export function isKanji(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0
  return (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x20000 && c <= 0x323af) || (c >= 0xf900 && c <= 0xfaff)
}
export const REPEAT = '々'

/** The kanji of a text, in order, each as often as it is written. */
export const kanjiOf = (text: string): string[] => [...text].filter(isKanji)

/** Whether a text has anything to read: a kanji, or the repeat mark. */
export const hasKanji = (text: string) => [...text].some(ch => isKanji(ch) || ch === REPEAT)

/** Katakana as hiragana (ー and anything else is kept). */
export const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
/** Hiragana as katakana. */
export const toKatakana = (s: string) => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))

export const isKana = (ch: string) => /[ぁ-ゖァ-ヺー]/.test(ch)
