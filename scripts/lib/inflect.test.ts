import { describe, expect, it } from 'vitest'
import { conj, ending, kindOf, type Word } from './inflect.ts'

const w = (lemma: string, type: string): Word => ({ lemma, type })
const all = (word: Word, forms: Record<string, string | undefined>) => {
  for (const [tail, said] of Object.entries(forms)) expect(conj(word, tail ? tail.split(' ') : []), `${word.lemma} + ${tail}`).toBe(said)
}

describe('a word with endings on it', () => {
  it('is a godan verb in each of its rows', () => {
    all(w('書く', '五段・カ行イ音便'), { '': '書く', 'て': '書いて', 'た': '書いた', 'ます': '書きます', 'ない': '書かない', 'ば': '書けば', 'う': '書こう', 'られる': '書かれる', 'させる': '書かせる', 'stem': '書き' })
    all(w('ていく', '五段・カ行促音便'), { 'て': 'ていって', 'た': 'ていった', 'ます た': 'ていきました', 'ない た': 'ていかなかった' })
    all(w('泳ぐ', '五段・ガ行'), { 'て': '泳いで', 'た': '泳いだ', 'たら': '泳いだら', 'たり': '泳いだり', 'ます': '泳ぎます' })
    all(w('出す', '五段・サ行'), { 'て': '出して', 'た': '出した', 'ない': '出さない', 'stem': '出し' })
    all(w('に先立つ', '五段・タ行'), { 'て': 'に先立って', 'stem': 'に先立ち', 'ます': 'に先立ちます' })
    all(w('死ぬ', '五段・ナ行'), { 'て': '死んで', 'た': '死んだ', 'ない': '死なない' })
    all(w('及ぶ', '五段・バ行'), { 'て': '及んで', 'ば': '及べば', 'ない': '及ばない', 'てる': '及んでる' })
    all(w('済む', '五段・マ行'), { 'て': '済んで', 'た': '済んだ', 'ます ん': '済みません', 'ます ん た': '済みませんでした' })
    all(w('に限る', '五段・ラ行'), { 'て': 'に限って', 'た': 'に限った', 'ます': 'に限ります', 'ない': 'に限らない', 'ば': 'に限れば', 'たら': 'に限ったら', 'てる': 'に限ってる' })
    all(w('と思う', '五段・ワ行促音便'), { 'て': 'と思って', 'た': 'と思った', 'ない': 'と思わない', 'ます う': 'と思いましょう', 'う': 'と思おう', 'ば': 'と思えば' })
    all(w('問う', '五段・ワ行ウ音便'), { 'て': '問うて', 'た': '問うた', 'ない': '問わない' })
  })
  it('knows the verbs that go their own way', () => {
    all(w('くださる', '五段・ラ行特殊'), { 'ます': 'くださいます', 'ます う': 'くださいましょう', 'た': 'くださった', 'ない': 'くださらない', 'stem': 'くださり', 'たい': 'くださりたい' })
    all(w('ある', '五段・ラ行'), { 'ない': 'ない', 'ない た': 'なかった', 'ます ん': 'ありません', 'た': 'あった', 'て': 'あって' })
    all(w('かかる', '五段・ラ行'), { 'ない': 'かからない' })
    all(w('にする', 'サ変・スル'), { 'て': 'にして', 'た': 'にした', 'ます う': 'にしましょう', 'ない': 'にしない', 'ば': 'にすれば', 'う': 'にしよう', 'られる て': 'にされて', 'させる': 'にさせる', 'stem': 'にし' })
    all(w('に関する', 'サ変・−スル'), { 'て': 'に関して', 'ます': 'に関します', 'ない': 'に関しない' })
    all(w('を禁ずる', 'サ変・−ズル'), { 'て': 'を禁じて', 'ます': 'を禁じます', 'ば': 'を禁ずれば' })
    all(w('てくる', 'カ変・クル'), { 'て': 'てきて', 'ます た': 'てきました', 'ない': 'てこない', 'ば': 'てくれば', 'う': 'てこよう' })
    all(w('に来る', 'カ変・来ル'), { 'て': 'に来て', 'ます': 'に来ます', 'ない': 'に来ない', 'られる': 'に来られる' })
    all(w('てくれる', '一段・クレル'), { 'た': 'てくれた', 'ない': 'てくれない', 'ます ん': 'てくれません' })
  })
  it('is an ichidan verb, and endings that are ichidan verbs in turn', () => {
    all(w('かねる', '一段'), { 'て': 'かねて', 'た': 'かねた', 'ます': 'かねます', 'ます た': 'かねました', 'ない': 'かねない', 'ば': 'かねれば', 'う': 'かねよう', 'たい': 'かねたい', 'たい ない': 'かねたくない', 'stem': 'かね', 'attr': 'かねる', 'だろう': 'かねるだろう', 'なら': 'かねるなら' })
    all(w('に耐える', '一段'), { 'られる ない': 'に耐えられない', 'られる ます た': 'に耐えられました', 'させる ない た': 'に耐えさせなかった' })
    all(w('読む', '五段・マ行'), { 'られる ない': '読まれない', 'させる られる た': '読ませられた' })
  })
  it('is an adjective, ない, たい or the copula', () => {
    all(w('にくい', '形容詞・アウオ段'), { 'た': 'にくかった', 'て': 'にくくて', 'ない': 'にくくない', 'ない た': 'にくくなかった', 'ば': 'にくければ', 'ます': 'にくいです', 'ます た': 'にくかったです', 'ます ん': 'にくくありません', 'stem': undefined, 'う': undefined })
    all(w('てほしい', '形容詞・イ段'), { 'た': 'てほしかった', 'て': 'てほしくて' })
    all(w('といい', '形容詞・イイ'), { 'た': 'とよかった', 'ば': 'とよければ', '': 'といい', 'ます': 'といいです' })
    all(w('しかない', '形容詞・アウオ段'), { 'た': 'しかなかった', 'ます': 'しかありません', 'ます た': 'しかありませんでした', 'ない': undefined, 'て': 'しかなくて' })
    all(w('ない', '特殊・ナイ'), { 'た': 'なかった', 'て': 'なくて', 'ば': 'なければ', 'ない': undefined, 'ます': undefined, 'う': undefined })
    all(w('たい', '特殊・タイ'), { 'た': 'たかった', 'ない': 'たくない', 'ます': 'たいです' })
    all(w('だ', '特殊・ダ'), { '': 'だ', 'ます': 'です', 'た': 'だった', 'ます た': 'でした', 'て': 'で', 'ない': 'ではない', 'ます ん': 'ではありません', 'ば': 'ならば', 'なら': 'なら', 'だろう': 'だろう', 'attr': undefined, 'う': undefined, 'られる': undefined })
    expect(conj(w('だ', '特殊・ダ'), ['attr'], true)).toBe('な')
  })
  it('is nothing for a word that does not inflect, or an ending it cannot take', () => {
    expect(kindOf(w('ず', '特殊・ヌ'))).toBeUndefined()
    expect(conj(w('べし', '文語・ベシ'), ['て'])).toBeUndefined()
    expect(conj(w('かねる', '一段'), ['た', 'ない'])).toBeUndefined()
    expect(conj(w('かねる', '一段'), ['ます', 'ば'])).toBeUndefined()
    expect(conj(w('書く', '五段・ハ行'), ['て'])).toBeUndefined()
    expect(conj(w('ゆく', '五段・カ行促音便ユク'), ['て'])).toBeUndefined()
  })
})

describe('an ending, from a word of a sentence', () => {
  const m = (surface_form: string, basic_form: string, pos: string, pos_detail_1: string, conjugated_type = '*') => ({ surface_form, basic_form, pos, pos_detail_1, conjugated_type })
  it('is named by its plain form, however it is written after the word before', () => {
    expect(ending(m('で', 'で', '助詞', '接続助詞'))).toBe('て')
    expect(ending(m('だ', 'だ', '助動詞', '*', '特殊・タ'))).toBe('た')
    expect(ending(m('だら', 'だ', '助動詞', '*', '特殊・タ'))).toBe('たら')
    expect(ending(m('ませ', 'ます', '助動詞', '*', '特殊・マス'))).toBe('ます')
    expect(ending(m('ん', 'ん', '助動詞', '*', '特殊・ヌ'))).toBe('ん')
    expect(ending(m('なかっ', 'ない', '助動詞', '*', '特殊・ナイ'))).toBe('ない')
    expect(ending(m('う', 'う', '助動詞', '*', '不変化型'))).toBe('う')
    expect(ending(m('れ', 'れる', '動詞', '接尾', '一段'))).toBe('られる')
    expect(ending(m('させ', 'させる', '動詞', '接尾', '一段'))).toBe('させる')
    expect(ending(m('てる', 'てる', '動詞', '非自立', '一段'))).toBe('てる')
  })
  it('is not a word that stands by itself', () => {
    expect(ending(m('だ', 'だ', '助動詞', '*', '特殊・ダ'))).toBeUndefined()
    expect(ending(m('ず', 'ぬ', '助動詞', '*', '特殊・ヌ'))).toBeUndefined()
    expect(ending(m('は', 'は', '助詞', '係助詞'))).toBeUndefined()
    expect(ending(m('で', 'で', '助詞', '格助詞'))).toBeUndefined()
    expect(ending(m('い', 'いる', '動詞', '非自立', '一段'))).toBeUndefined()
    expect(ending(m('て', 'てる', '動詞', '非自立', '一段'))).toBeUndefined()
  })
})
