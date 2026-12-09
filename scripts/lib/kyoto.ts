// The Japanese-English Bilingual Corpus of Wikipedia's Kyoto Articles (NICT, CC BY-SA 3.0): articles of the Japanese
// Wikipedia on Kyoto, its history and its culture, each sentence translated by hand and checked twice. Written
// prose: the grammar of the upper levels is at home in it, and Tatoeba's everyday sentences have little of that.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

/** A sentence of an article. title: the article's, as it was in the Japanese Wikipedia of June 2008. */
export type Prose = { title: string; ja: string; en: string }

/** The files in a .tar.gz, one after the other. */
export function* untar(file: string): Generator<{ name: string; data: Buffer }> {
  const tar = gunzipSync(readFileSync(file), { maxOutputLength: 1 << 30 })
  for (let at = 0; at + 512 <= tar.length;) {
    const head = tar.subarray(at, at + 512)
    if (head[0] === 0) break
    const field = (from: number, to: number) => head.subarray(from, to).toString('utf8').replace(/\0[^]*$/, '')
    const size = parseInt(field(124, 136).trim(), 8), type = String.fromCharCode(head[156])
    if (!Number.isFinite(size)) throw new Error(`not a tar file: ${file}`)
    if (type === '0' || type === '\0') yield { name: (field(345, 500) && field(345, 500) + '/') + field(0, 100), data: tar.subarray(at + 512, at + 512 + size) }
    at += 512 + Math.ceil(size / 512) * 512
  }
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const text = (xml: string) => xml.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : NAMED[name] ?? all).replace(/\s+/g, ' ').trim()

/** What an encyclopedia's sentences are full of, and a sentence shown by itself is better without: readings and
 * dates in brackets, lists, formulas, words in other scripts, the marks of a list or a table. */
const CLUTTER = /[（）［］｛｝〔〕【】『』＜＞：；＝→※＊｜／〜…‥？！]|[!-/:-@[-`{-~]|[A-Za-zＡ-Ｚａ-ｚ]|・.*・/
const JAPANESE = /[぀-ヿ㐀-鿿]/
const count = (text: string, ch: string) => text.split(ch).length - 1

/** Whether a sentence can be shown by itself: whole, of a length to take in, plain, and with a translation that is
 * its own and not a note on how the Japanese is written. */
export function fit(ja: string, en: string): boolean {
  const n = [...ja].length
  return n >= 12 && n <= 48 && ja.endsWith('。') && ja.indexOf('。') === ja.length - 1 && !CLUTTER.test(ja)
    && /[0-9０-９぀-ヿ㐀-鿿]/.test(ja[0]) && count(ja, '、') <= 3 && count(ja, '「') === count(ja, '」')   // not the end of a quotation
    && en.length >= 12 && en.length <= 160 && !JAPANESE.test(en) && /[.!?]["')]?$/.test(en)
}

/** The sentences of one article that can be shown by themselves, each with the translation as last checked. */
export function sentences(xml: string): Prose[] {
  const title = text(/<tit>\s*<j>([^<]*)<\/j>/.exec(xml)?.[1] ?? '')
  if (!title) return []
  const out: Prose[] = []
  for (const m of xml.matchAll(/<sen id="\d+">\s*<j>([^<]*)<\/j>([^]*?)<\/sen>/g)) {
    const ja = text(m[1]), en = text(/<e type="check"[^>]*>([^<]*)<\/e>/.exec(m[2])?.[1] ?? '')
    if (fit(ja, en)) out.push({ title, ja, en })
  }
  return out
}

/** All of them, from the corpus as it is downloaded. */
export function loadKyoto(file: string): Prose[] {
  const out: Prose[] = []
  for (const { name, data } of untar(file)) if (name.endsWith('.xml')) out.push(...sentences(data.toString('utf8')))
  return out
}
