// Japanese inflection, as far as it is needed to put a grammar pattern into the form a sentence has another in:
// かねる as かねました where the sentence has ざるを得ませんでした.
//
// A word is given as the dictionary has it, with the name the tokeniser's dictionary (IPADIC) gives its way of
// inflecting. What it is to become is a list of the endings it takes, each named by its plain form:
//
//   て た たら たり ば    ます ない ん う たい    られる させる    てる
//
// so that 行く with [ます ん た] is 行きませんでした, and with [られる ない] 行かれない. Four more name what no ending
// marks: stem (行き, before なさい or そうだ), attr (the form before a noun: だ is な there), なら, and だろう or
// でしょう. A word that cannot take an ending gives nothing: nothing is made up.

/** A word that inflects: as the dictionary has it, and how it inflects (IPADIC's 活用型). */
export type Word = { lemma: string; type: string }

const ROWS: Record<string, string> = {
  カ: 'かきくけこ', ガ: 'がぎぐげご', サ: 'さしすせそ', タ: 'たちつてと', ナ: 'なにぬねの', バ: 'ばびぶべぼ', マ: 'まみむめも', ラ: 'らりるれろ', ワ: 'わいうえお',
}
const A = 0, I = 1, E = 3, O = 4

type Kind = 'v5' | 'v1' | 'suru' | 'zuru' | 'kuru' | 'adj' | 'nai' | 'tai' | 'da'

/** How a word inflects, in the few ways that differ; nothing for a word that does not, or in a way not known here. */
export function kindOf(w: Word): Kind | undefined {
  const { type, lemma } = w
  if (type.startsWith('五段・')) return ROWS[type[3]]?.[2] === lemma.at(-1) ? 'v5' : undefined
  if (type === '一段' || type === '一段・クレル' || type === '一段・得ル') return lemma.endsWith('る') ? 'v1' : undefined
  if (type === 'サ変・スル' || type === 'サ変・−スル') return lemma.endsWith('する') ? 'suru' : undefined
  if (type === 'サ変・−ズル') return lemma.endsWith('ずる') ? 'zuru' : undefined
  if (type === 'カ変・クル' || type === 'カ変・来ル') return lemma.endsWith('くる') || lemma.endsWith('来る') ? 'kuru' : undefined
  if (type.startsWith('形容詞・')) return lemma.endsWith('い') ? 'adj' : undefined
  if (type === '特殊・ナイ') return lemma === 'ない' ? 'nai' : undefined
  if (type === '特殊・タイ') return lemma === 'たい' ? 'tai' : undefined
  if (type === '特殊・ダ' || type === '特殊・デス') return 'da'
  return undefined
}

/** What follows the stem of ます, of ない, and of an adjective: the rest of the endings, on that ending. */
function masu(rest: string[]): string | undefined {
  switch (rest.join(' ')) {
    case '': return 'ます'
    case 'た': return 'ました'
    case 'ん': return 'ません'
    case 'ん た': return 'ませんでした'
    case 'う': return 'ましょう'
    case 'て': return 'まして'
  }
  return undefined
}
function nai(rest: string[]): string | undefined {
  switch (rest.join(' ')) {
    case '': case 'attr': return 'ない'
    case 'た': return 'なかった'
    case 'て': return 'なくて'
    case 'ば': return 'なければ'
    case 'たら': return 'なかったら'
    case 'たり': return 'なかったり'
    case 'なら': return 'ないなら'
    case 'だろう': return 'ないだろう'
    case 'でしょう': return 'ないでしょう'
  }
  return undefined
}
/** s: the adjective without its い (よ for いい); base: as the dictionary has it. */
function adjective(s: string, base: string, tail: string[]): string | undefined {
  if (tail[0] === 'ない') { const n = nai(tail.slice(1)); return n && `${s}く${n}` }
  switch (tail.join(' ')) {
    case '': case 'attr': return base
    case 'た': return `${s}かった`
    case 'て': return `${s}くて`
    case 'ば': return `${s}ければ`
    case 'たら': return `${s}かったら`
    case 'たり': return `${s}かったり`
    case 'ます': return `${base}です`
    case 'ます た': return `${s}かったです`
    case 'ます ん': return `${s}くありません`
    case 'ます ん た': return `${s}くありませんでした`
    case 'なら': return `${base}なら`
    case 'だろう': return `${base}だろう`
    case 'でしょう': return `${base}でしょう`
  }
  return undefined
}

/** The copula, plain: だ. Before a noun it is な only after the words that take な (よう, そう, みたい): `na`. */
function copula(tail: string[], na: boolean): string | undefined {
  switch (tail.join(' ')) {
    case '': return 'だ'
    case 'ます': return 'です'
    case 'た': return 'だった'
    case 'ます た': return 'でした'
    case 'て': return 'で'
    case 'ない': return 'ではない'
    case 'ない た': return 'ではなかった'
    case 'ない て': return 'ではなくて'
    case 'ます ん': return 'ではありません'
    case 'ます ん た': return 'ではありませんでした'
    case 'ば': return 'ならば'
    case 'なら': return 'なら'
    case 'たら': return 'だったら'
    case 'たり': return 'だったり'
    case 'だろう': return 'だろう'
    case 'でしょう': return 'でしょう'
    case 'attr': return na ? 'な' : undefined
  }
  return undefined
}

/** A verb's stems. masu: before ます, and stem by itself and before たい (くださいます, but くださりたい); ta: before て
 * and た, and whether those are で and だ after it. */
function stems(w: Word, kind: Kind): { masu: string; stem: string; nai: string; ta: string; voiced: boolean; ba: string; vol: string; pass: string; caus: string } | undefined {
  const { lemma, type } = w
  if (kind === 'v5') {
    const row = ROWS[type[3]], head = lemma.slice(0, -1), on = (v: number) => head + row[v]
    const how = type.slice(5)
    const ta = type[3] === 'カ' ? (how === '促音便' ? 'っ' : how === 'イ音便' ? 'い' : undefined)
      : type[3] === 'ガ' || type[3] === 'サ' ? row[I] === 'ぎ' ? 'い' : 'し'
      : type[3] === 'ナ' || type[3] === 'バ' || type[3] === 'マ' ? 'ん'
      : type[3] === 'ワ' ? (how === 'ウ音便' ? 'う' : 'っ') : 'っ'
    if (ta === undefined) return undefined
    // くださる and its like have い before ます
    return {
      masu: how === '特殊' ? head + 'い' : on(I), stem: on(I), nai: on(A), ta: head + ta, voiced: 'ガナバマ'.includes(type[3]),
      ba: on(E) + 'ば', vol: on(O) + 'う', pass: on(A) + 'れる', caus: on(A) + 'せる',
    }
  }
  if (kind === 'v1') {
    const s = lemma.slice(0, -1)
    return { masu: s, stem: s, nai: s, ta: s, voiced: false, ba: s + 'れば', vol: s + 'よう', pass: s + 'られる', caus: s + 'させる' }
  }
  if (kind === 'suru') {
    const s = lemma.slice(0, -2)
    return { masu: s + 'し', stem: s + 'し', nai: s + 'し', ta: s + 'し', voiced: false, ba: s + 'すれば', vol: s + 'しよう', pass: s + 'される', caus: s + 'させる' }
  }
  if (kind === 'zuru') {
    const s = lemma.slice(0, -2)
    return { masu: s + 'じ', stem: s + 'じ', nai: s + 'じ', ta: s + 'じ', voiced: false, ba: s + 'ずれば', vol: s + 'じよう', pass: s + 'じられる', caus: s + 'じさせる' }
  }
  if (kind === 'kuru') {
    // 来る is written the same in every form; くる is not
    const kanji = lemma.endsWith('来る'), s = lemma.slice(0, -2), k = (kana: string) => s + (kanji ? '来' : kana)
    return { masu: k('き'), stem: k('き'), nai: k('こ'), ta: k('き'), voiced: false, ba: k('く') + 'れば', vol: k('こ') + 'よう', pass: k('こ') + 'られる', caus: k('こ') + 'させる' }
  }
  return undefined
}

/** A word with endings on it, or nothing where it cannot take them. na: a copula that is な before a noun. */
export function conj(w: Word, tail: string[], na = false): string | undefined {
  const kind = kindOf(w)
  if (!kind) return undefined
  if (!tail.length) return w.lemma
  if (kind === 'da') return copula(tail, na)
  if (kind === 'nai') return tail[0] === 'ない' || tail[0] === 'ます' ? undefined : nai(tail)
  if (kind === 'tai') return adjective('た', 'たい', tail)
  if (kind === 'adj') {
    // ない, the adjective: politely ありません
    if (w.lemma.endsWith('ない') && tail[0] === 'ます') {
      const said = tail.join(' ') === 'ます' ? 'ありません' : tail.join(' ') === 'ます た' ? 'ありませんでした' : undefined
      return said && w.lemma.slice(0, -2) + said
    }
    if (w.lemma.endsWith('ない') && tail[0] === 'ない') return undefined
    const good = w.type === '形容詞・イイ' && /(?:いい|よい)$/.test(w.lemma)
    return adjective(w.lemma.slice(0, good ? -2 : -1) + (good ? 'よ' : ''), w.lemma, tail)
  }
  const s = stems(w, kind)
  if (!s) return undefined
  const [first, ...rest] = tail, last = !rest.length
  const on = (stem: string, more: string | undefined) => more === undefined ? undefined : stem + more
  switch (first) {
    case 'て': return last ? s.ta + (s.voiced ? 'で' : 'て') : undefined
    case 'てる': return last ? s.ta + (s.voiced ? 'でる' : 'てる') : undefined
    case 'た': return last ? s.ta + (s.voiced ? 'だ' : 'た') : undefined
    case 'たら': return last ? s.ta + (s.voiced ? 'だら' : 'たら') : undefined
    case 'たり': return last ? s.ta + (s.voiced ? 'だり' : 'たり') : undefined
    case 'ば': return last ? s.ba : undefined
    case 'う': return last ? s.vol : undefined
    case 'stem': return last ? s.stem : undefined
    case 'attr': return last ? w.lemma : undefined
    case 'なら': case 'だろう': case 'でしょう': return last ? w.lemma + first : undefined
    case 'ます': return on(s.masu, masu(rest))
    case 'たい': return on(s.stem, adjective('た', 'たい', rest))
    // ある is not あらない but ない
    case 'ない': return /(?:^|[^ぁ-ゖ])ある$/.test(w.lemma) ? on(w.lemma.slice(0, -2), nai(rest)) : on(s.nai, nai(rest))
    case 'られる': return conj({ lemma: s.pass, type: '一段' }, rest)
    case 'させる': return conj({ lemma: s.caus, type: '一段' }, rest)
  }
  return undefined
}

/** An ending as it is named here, from a word of a sentence that follows an inflected word; nothing if it is not
 * one. て and た are named so after 読ん too, られる after 読ま, and う in 食べよう. */
export function ending(m: { surface_form: string; basic_form: string; pos: string; pos_detail_1: string; conjugated_type: string }): string | undefined {
  const s = m.surface_form, l = m.basic_form
  if (m.pos === '助詞') {
    if (m.pos_detail_1 === '接続助詞') return s === 'て' || s === 'で' ? 'て' : s === 'ば' ? 'ば' : undefined
    if (m.pos_detail_1 === '並立助詞') return s === 'たり' || s === 'だり' ? 'たり' : undefined
    return undefined
  }
  if (m.pos === '助動詞') {
    if (m.conjugated_type === '特殊・タ') return s === 'た' || s === 'だ' ? 'た' : s === 'たら' || s === 'だら' ? 'たら' : undefined
    if (m.conjugated_type === '特殊・マス') return 'ます'
    if (m.conjugated_type === '特殊・ナイ') return 'ない'
    if (m.conjugated_type === '特殊・タイ') return 'たい'
    if (m.conjugated_type === '特殊・ヌ') return s === 'ん' ? 'ん' : undefined
    if (m.conjugated_type === '不変化型') return l === 'う' || l === 'よう' ? 'う' : undefined
    return undefined
  }
  if (m.pos === '動詞' && m.pos_detail_1 === '接尾') return l === 'れる' || l === 'られる' ? 'られる' : l === 'せる' || l === 'させる' ? 'させる' : undefined
  if (m.pos === '動詞' && m.pos_detail_1 === '非自立') return (l === 'てる' || l === 'でる') && s === l ? 'てる' : undefined
  return undefined
}
