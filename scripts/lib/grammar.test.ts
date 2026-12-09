import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { plain } from '../../src/core/furigana.ts'
import { bare } from '../../src/quiz/cloze.ts'
import { confusable, finder, fitOf, hits, learn, offerAs, parseTitle, patterns, same, search, shortMeaning, toks, withFurigana, type Fit, type Morph, type Pattern, type Point, type Real } from './grammar.ts'

let tokenise: (text: string) => Morph[]
beforeAll(async () => {
  const tokenizer = await (createRequire(import.meta.url)('kuromojin') as { getTokenizer(): Promise<{ tokenize(text: string): Morph[] }> }).getTokenizer()
  tokenise = text => tokenizer.tokenize(text)
})

/** A lesson; its meaning is its own, as patterns that mean the same are not offered for one another. */
const lesson = (title: string, examples: string[], short = `Means '${title.replace(/[ -~]/g, '')}'.`): Point => ({ title, short_explanation: short, examples: examples.map(jp => ({ jp, en: '' })) })
const real = (id: number, ja: string): Real => ({ id, ja, furi: ja, reviewed: true, en: `sentence ${id}`, indexed: true, tokens: [] })
/** The patterns of some lessons, learned from their examples. */
const learned = (...lessons: [level: number, point: Point][]) => {
  const all = patterns(lessons.map(([level, point]) => ({ level, point })))
  learn(all, tokenise)
  return all
}
/** What is marked of a sentence where a pattern is found in it. */
const found = (alts: string[][], text: string) => hits(toks(tokenise(text)), alts).map(h => h.spans.map(([a, b]) => text.slice(a, b)).join('…'))

describe('titles', () => {
  it('are a pattern to show and pieces to look for', () => {
    expect(parseTitle('Noun を はじめとして (Noun wo hajime to shite)')).toEqual({ pat: 'Noun をはじめとして', alts: [['をはじめとして']], open: true })
    expect(parseTitle('～か～ないかのうちに (〜ka〜naika no uchi ni)').alts).toEqual([['か', 'ないかのうちに']])
    expect(parseTitle('A。それなら B。(A. Sore nara B.)')).toEqual({ pat: 'A。それなら B', alts: [['それなら']], open: true })
    expect(parseTitle('文A。それで 文B (Bun A. Sorede Bun B)').pat).toBe('A。それで B')
    expect(parseTitle('あまり～ないです (amari ~ nai desu)')).toEqual({ pat: 'あまり～ないです', alts: [['あまり', 'ないです']], open: false })
    expect(parseTitle('Aと Bと どちら～ (A to B to dochira~)').pat).toBe('A と B とどちら～')
  })
  it('leave out the る that stands for a verb as the dictionary has it', () => {
    expect(parseTitle('Verb る こと が できます (ru koto ga dekimasu)')).toMatchObject({ pat: 'Verb ることができます', alts: [['ことができます']] })
    expect(parseTitle('Verb ようか Verbるまいか (Verb you ka Verb ru mai ka)').alts).toEqual([['ようか', 'まいか']])
    expect(parseTitle('Verb られる (〜rareru)').alts).toEqual([['られる']])
  })
  it('name several ways of saying a pattern', () => {
    expect(parseTitle('い-Adjective く する/なる (i-Adjective kusuru/naru)')).toMatchObject({ pat: 'い-Adjective くする / なる', alts: [['くする'], ['くなる']] })
    expect(parseTitle('Noun ごとき / Noun ごとく (〜gotoki/〜gotoku)').alts).toEqual([['ごとき'], ['ごとく']])
    expect(parseTitle('Noun を皮切りに / を皮切りにして (Noun wo kawakiri ni / wo kawakiri ni shite)').alts).toEqual([['を皮切りに'], ['を皮切りにして']])
    expect(parseTitle('Verbる / Noun(である) + 限り(は) (kagiri (wa))').alts).toEqual([['限り']])
    expect(parseTitle('～（場所）に～があります (〜basho ni 〜 ga arimasu)').alts).toEqual([['に', 'があります']])
  })
  it('that name one pattern are told from those that name two', () => {
    expect(same('Verb ように', '～ように')).toBe(true)
    expect(same('A にしろ B にしろ', '～にしろ～にしろ')).toBe(true)
    expect(same('Noun に～', '～に')).toBe(true)
    expect(same('Verb がてら', 'Noun がてら')).toBe(false)
    expect(same('な-Adjective に Verb', '～に')).toBe(false)
    expect(same('～ように', '～ようになる')).toBe(false)
    expect(same('Verb に行きます', 'Noun に行きます')).toBe(false)
  })
  it('merge into the easiest lesson, and not through a third', () => {
    const all = patterns([
      { level: 3, point: lesson('～ように (〜you ni)', []) }, { level: 4, point: lesson('Verb ように (〜you ni)', []) },
      { level: 5, point: lesson('な-Adjective で～', []) }, { level: 5, point: lesson('Nounで～ (Noun de ~)', []) }, { level: 4, point: lesson('～で (〜de)', []) },
    ])
    expect(all.map(p => [p.id, p.others.length])).toEqual([['5:な-Adjective で～', 0], ['5:Noun で～', 1], ['4:Verb ように', 1]])
  })
})

describe('a short meaning', () => {
  it('is what the explanation quotes', () => {
    expect(shortMeaning("Express the superlative degree; 'the most', 'the best', 'the least'.")).toBe('the most; the best; the least')
    expect(shortMeaning("Expresses obligation; 'don't have to', 'needn't'.")).toBe("don't have to; needn't")
    expect(shortMeaning('A suffix meaning “to appear/to become ~,” often used with certain adjectives or nouns.')).toBe('to appear/to become ~')
  })
  it('is the explanation where it quotes nothing', () => {
    expect(shortMeaning('To become; to change into; to turn into.')).toBe('To become; to change into; to turn into')
    expect(shortMeaning(`${'word '.repeat(30)}end.`).length).toBeLessThan(100)
  })
})

describe('finding a pattern', () => {
  it('takes pieces only where words begin and end', () => {
    expect(found([['まい']], 'もう二度と行くまい。')).toEqual(['まい'])
    expect(found([['まい']], 'これでおしまいです。')).toEqual([])
    expect(found([['ぶった']], '彼は帽子をかぶった。')).toEqual([])
    expect(found([['うちに']], '若いうちに勉強しなさい。')).toEqual(['うちに'])
  })
  it('knows the shapes a word of a pattern takes', () => {
    expect(found([['ている']], '本を読んでいます。')).toEqual(['でい'])                  // で for て, and います for いる
    expect(found([['たあとで']], '薬を飲んだあとで寝た。')).toEqual(['だあとで'])
    expect(found([['かねる']], '私には決めかねます。')).toEqual(['かね'])
    expect(found([['ことだ']], '大切なのは続けることです。')).toEqual(['ことです'])
    expect(found([['ようと思う']], '来年は日本に行こうと思います。')).toEqual(['うと思い'])
    expect(found([['られる']], '先生に名前を呼ばれた。')).toEqual(['れ'])
    expect(found([['くなる']], '部屋が暖かくなった。')).toEqual(['くなっ'])
    expect(found([['しか', 'ない']], '百円しか持っていません。')).toEqual(['しか…ません'])
  })
  it('does not take a て in the middle of a piece for a で', () => {
    expect(found([['ぬいて']], '彼は帽子をぬいで部屋に入った。')).toEqual([])
  })
  it('takes the pieces in order, with words between and no full stop', () => {
    expect(found([['か', 'ないかのうちに']], '駅に着くか着かないかのうちに、雨が降り出した。')).toEqual(['か…ないかのうちに'])
    expect(found([['あまり', 'ない']], 'あまり。高くない。')).toEqual([])
    expect(found([['と', 'ともに']], '彼とともに行く。')).toEqual([])
  })
})

describe('patterns learned from their lessons', () => {
  it('are looked for when most of their examples have them, and they are long enough', () => {
    const [ga, toka, uchini, mai, yoso] = learned(       // easiest first
      [3, lesson('～うちに (〜uchi ni)', ['若いうちに勉強しなさい。', '雨が降らないうちに帰ろう。', '熱いうちに食べてください。', '知らないうちに寝ていた。'])],
      [5, lesson('～が (〜ga)', ['私が行きます。', '雨が降る。', '猫が好きだ。', '彼が来た。'])],
      [2, lesson('～まい (〜mai)', ['もう二度と行くまい。', '彼は来るまい。', '雨は降るまいと思う。', '決して忘れるまい。'])],
      [1, lesson('Noun をよそに (~wo yoso ni)', ['親の心配を無視して、彼は出かけた。', '反対を押し切った。', '彼は遊び続けた。', '親の反対をよそに、彼女は結婚した。'])],
      [4, lesson('A とか B とか', ['本とか雑誌とかを読む。', '犬とか猫とかが好きだ。', '映画とか音楽とかの話をした。', '肉とか魚とかを買った。'])],
    )
    expect([uchini.search, uchini.own]).toEqual([true, 4])
    expect([ga.search, ga.why]).toEqual([false, 'too short to tell from other uses'])
    expect(mai.search).toBe(true)                    // two kana, but one word and the whole pattern
    expect([yoso.search, yoso.why]).toEqual([false, 'found in 1 of its 4 examples'])
    expect(toka.search).toBe(true)                   // two kana, said twice
  })
  it('are found in a sentence where they are used as in their lessons', () => {
    const all = learned(
      [1, lesson('～とはいえ (～to wa ie)', ['春とはいえ、まだ寒い。', '子供とはいえ、許せない。', '安いとはいえ、買えない。', '近いとはいえ、歩けば一時間かかる。'])],
      [1, lesson('A かたわら B (A katawara B)', ['彼は働くかたわら、小説を書いている。', '勉強のかたわら、アルバイトをする。', '教師をするかたわら、絵を描く。', '仕事のかたわら、ボランティアをしている。'])],
      [3, lesson('～こと (〜koto)', ['歌うことが好きだ。', '大切なことを忘れた。', '日本に行ったことがない。', '読むことは楽しい。'])],
      [4, lesson('Verb ることができる (〜ru koto ga dekiru)', ['泳ぐことができる。', '漢字を読むことができます。', '明日は行くことができない。', '一人で帰ることができた。'])],
    )
    const find = finder(all), names = (text: string) => find(toks(tokenise(text))).map(x => x.p.pat)
    expect(names('日曜日とはいえ、店は開いている。')).toEqual(['～とはいえ'])
    expect(names('それが正しいとはいえない。')).toEqual([])                        // 言えない: the verb is not the pattern's
    expect(names('母は家事のかたわら、英語を教えている。')).toEqual(['A かたわら B'])
    expect(names('王妃は王のかたわらに立っていた。')).toEqual([])                    // a place, not "while"
    expect(names('彼は英語を話すことができる。')).toEqual(['Verb ることができる'])       // and not こと: the longer one has it
  })
  it('keep the best real sentences, marked, and their lessons own', () => {
    const all = learned([2, lesson('～にもかかわらず (〜ni mo kakawarazu)', ['雨にもかかわらず、試合は行われた。', '努力したにもかかわらず、失敗した。', '休日にもかかわらず、会社に行った。', '忙しいにもかかわらず、手伝ってくれた。'])])
    const sents = [real(1, '彼は病気にもかかわらず学校へ行った。'), real(2, '今日は良い天気です。'), real(3, '雨にもかかわらず彼は来た。'), { ...real(4, '悪天候にもかかわらず出かけた。'), furi: undefined }]
    search(all, sents, tokenise, new Map())
    const [p] = all
    expect(p.count).toBe(3)
    expect(p.ex.map(ex => ex[2])).toEqual([1, 3, 4])
    for (const [ja, , , from, to] of p.ex) expect(plain(ja).slice(from, to)).toBe('にもかかわらず')
    expect(p.ex[2][0]).toBe('[悪天候|あくてんこう]にもかかわらず[出|で]かけた。')           // furigana made where Tatoeba has none
    expect(p.hx).toHaveLength(4)
    expect(p.hx[0]).toEqual(['[雨|あめ]にもかかわらず、[試合|しあい]は[行|おこな]われた。', '', 'hanabira', 1, 8])
  })
})

describe('written prose', () => {
  const pattern = () => learned([1, lesson('～とはいえ (〜to wa ie)', ['日曜日とはいえ、店は開いている。', '春とはいえ、まだ寒い。', '子供とはいえ、許されない。', '知らなかったとはいえ、失礼しました。'])])
  const prose = (title: string, ja: string) => ({ title, ja, en: `of ${title}` })
  const level = () => undefined
  it('fills what Tatoeba leaves, after Tatoeba\'s own: whole sentences, the plainest first, one an article', () => {
    const all = pattern(), [p] = all
    search(all, [real(1, '冗談とはいえ、言い過ぎだ。')], tokenise, new Map(), {}, { level, sents: [
      prose('姉小路', '引退したとはいえ、政治的な発言力は保っていた。'),
      prose('姉小路', '年を取ったとはいえ、まだ元気に働いていた。'),                       // the article has given one
      prose('藤原道長', '藤原道長は京都とはいえ、平安京の外に住んでいた。'),                  // little but names: not shown
      prose('洛南高等学校', '京都とはいえ、町の外れはとても静かであった。'),                   // a name: after the plain ones
      prose('地歌', 'とはいえ、箏のみの作品が圧倒的に増えていく。'),                        // goes on from the sentence before
      prose('四条大宮駅', '有名とはいえ、交差点の角に存する小さな駅。'),                     // ends in a noun: a note
      prose('日本酒', '甘口とはいえ、後味はすっきりとしている。'),
      prose('書道', '今日は良い天気なので、公園を散歩した。'),
    ] })
    expect(p.ex.map(ex => ex[2])).toEqual([1, 'kyoto:日本酒', 'kyoto:姉小路', 'kyoto:洛南高等学校'])
    expect(p.count).toBe(1)                                                     // what orders the patterns is Tatoeba's alone
    expect(p.also).toBe(5)
    const [ja, en, , from, to] = p.ex[1]
    expect(ja).toBe('[甘口|あまくち]とはいえ、[後味|あとあじ]はすっきりとしている。')        // a machine's furigana
    expect(en).toBe('of 日本酒')
    expect(plain(ja).slice(from, to)).toBe('とはいえ')
    expect(p.found).toHaveLength(4)
  })
  it('is not looked in for a pattern with sentences enough, or one kept out of it by hand', () => {
    const sents = { level, sents: [prose('日本酒', '甘口とはいえ、後味はすっきりとしている。')] }
    const all = pattern()
    search(all, ['冗談', '休日', '仕事', '家族', '友人'].map((w, i) => real(i + 1, `${w}とはいえ、それは言い過ぎだと思う。`.replace('それは', `${w}でも`))), tokenise, new Map(), {}, sents)
    expect(all[0].ex.map(ex => ex[2])).toEqual([1, 2, 3, 4, 5])
    expect(all[0].also).toBe(0)
    const kept = pattern()
    search(kept, [], tokenise, new Map(), { '1:～とはいえ': { prose: false } }, sents)
    expect(kept[0].ex).toEqual([])
    const denied = pattern()
    search(denied, [], tokenise, new Map(), { '1:～とはいえ': { deny: ['甘口とはいえ、後味はすっきりとしている。'] } }, sents)
    expect(denied[0].ex).toEqual([])
  })
  it('prefers sentences in the words of the lists, at the pattern\'s level or below', () => {
    const all = pattern()
    const levels = new Map([['後味', 1], ['甘口', 1], ['元気', 5], ['年', 5], ['働く', 5], ['取る', 5]])
    search(all, [], tokenise, new Map(), {}, { level: f => levels.get(f), sents: [
      prose('甲', '碩学とはいえ、蘊蓄を披瀝するのは憚られた。'),                           // words no list has
      prose('乙', '年を取ったとはいえ、まだ元気に働いていた。'),
    ] })
    expect(all[0].ex.map(ex => ex[2])).toEqual(['kyoto:乙', 'kyoto:甲'])
  })
})

describe('what is offered in a pattern\'s place', () => {
  it('follows the same form of word, ends as it does, and is not written inside it', () => {
    const all = learned(
      [2, lesson('～ざるを得ない', ['行かざるを得ない。', '認めざるを得ない。', '彼に頼まざるを得ない。', '笑わざるを得ない。'])],
      [2, lesson('～ずにはいられない', ['笑わずにはいられない。', '泣かずにはいられない。', '彼は言わずにはいられない。', '食べずにはいられない。'])],
      [2, lesson('～ざるを得ないほど', ['行かざるを得ないほどだ。', '泣かざるを得ないほど悲しい。', '認めざるを得ないほどだ。', '笑わざるを得ないほどだ。'])],
      [2, lesson('Verb ることができる', ['泳ぐことができる。', '日本語を話すことができる。', '見ることができる。', '行くことができる。'])],
      [2, lesson('Verb べきだ', ['行くべきだ。', '君は話すべきだ。', '早く寝るべきだ。', '彼に言うべきだ。'])],
      [2, lesson('～ものの', ['行くものの、気が進まない。', '買ったものの、使わない。', '言ったものの、自信がない。', '見るものの、分からない。'])],
      [2, lesson('Noun にとって', ['私にとって大切だ。', '彼にとって難しい。', '子供にとって良い。', '学生にとって必要だ。'])],
      [2, lesson('あまり～ない', ['あまり高くない。', 'あまり食べない。', 'あまり好きではない。', 'あまり行かない。'])],
    )
    search(all, [real(1, '彼は一人で行かざるを得なかった。'), real(2, '私は彼に話すことができる。')], tokenise, new Map())
    const offered = confusable(all)
    const as = (p: number, s = 0) => offered[p][s]!.map(o => typeof o === 'number' ? bare(all[o].pat) : o[1])
    const at = (pat: string) => all.findIndex(p => p.pat === pat)
    // after 行か: the one other pattern seen after that form comes first. Each is in the past, as the pattern is
    // there; what cannot be put in the past is not offered
    expect(all[at('～ざるを得ない')].ex[0].slice(3)).toEqual([7, 15])
    const forced = as(at('～ざるを得ない'))
    expect(forced[0]).toBe('ずにはいられなかった')
    expect(forced).toContain('べきだった')
    expect(forced).toContain('ことができた')
    expect(forced.at(-1)).toBe('あまり～なかった')                             // two pieces for one blank: only for want of others
    expect(forced.some(o => /ほど|ものの|にとって/.test(o)), forced.join(' ')).toBe(false)
    // after 話す, and as its title has it: the pattern that follows a verb as the dictionary has it, and closes a
    // clause; what does not inflect is offered too, after what ends a clause as it does
    const can = as(at('Verb ることができる'))
    expect(can[0]).toBe('べきだ')
    expect(can.indexOf('ざるを得ない')).toBeLessThan(can.indexOf('にとって'))
    // a pattern with no sentence kept has no blank to fill
    expect(offered[at('Noun にとって')]).toEqual([])
  })
})

describe('the form a pattern has in a sentence', () => {
  let all: Pattern[]
  beforeAll(() => {
    all = learned(
      [1, lesson('Noun に限る', ['夏はビールに限る。', '疲れたときは寝るに限る。', '冬は鍋に限る。', '旅行は京都に限る。'])],
      [2, lesson('～ざるを得ない', ['行かざるを得ない。', '認めざるを得ない。', '彼に頼まざるを得ない。', '笑わざるを得ない。'])],
      [2, lesson('～かねる', ['私には決めかねる。', '賛成しかねる。', 'その質問には答えかねる。', '理解しかねる。'])],
      [2, lesson('～しかない', ['待つしかない。', '行くしかない。', 'やるしかない。', '謝るしかない。'])],
      [3, lesson('～ことだ', ['大切なのは続けることだ。', '早く寝ることだ。', '無理をしないことだ。', '毎日練習することだ。'])],
      [3, lesson('～にくい', ['この薬は飲みにくい。', '歩きにくい道だ。', '言いにくい話だ。', '分かりにくい説明だ。'])],
      [4, lesson('Verb ている', ['本を読んでいる。', '雨が降っている。', '彼は寝ている。', '音楽を聞いている。'])],
      [4, lesson('Verb ておく', ['切符を買っておく。', '窓を開けておく。', '名前を書いておく。', '先に読んでおく。'])],
      [4, lesson('Verb 続ける', ['彼は走り続ける。', '雨が降り続ける。', '本を読み続ける。', '仕事を続ける。'])],
      [4, lesson('Verb ようと思う', ['日本に行こうと思う。', '早く寝ようと思う。', '本を買おうと思う。', '彼に会おうと思う。'])],
      [4, lesson('Verb てくれる', ['兄が手伝ってくれる。', '友達が教えてくれる。', '母が作ってくれる。', '彼が来てくれる。'])],
      [5, lesson('Noun にします', ['コーヒーにします。', 'これにします。', '明日にします。', '魚にします。'])],
      [1, lesson('Noun をよそに', ['親の心配をよそに、彼は出かけた。', '反対をよそに、計画は進んだ。', '不安をよそに、彼は笑った。', '批判をよそに、彼は続けた。'])],
    )
  })
  const pattern = (pat: string) => all.find(p => p.pat === pat)!
  /** A pattern in a sentence, as a blank. */
  const fit = (pat: string, text: string): Fit | undefined => {
    const p = pattern(pat), ts = toks(tokenise(text)), hit = hits(ts, p.alts).sort((a, b) => b.size - a.size)[0]
    expect(hit, `${pat} in ${text}`).toBeDefined()
    return fitOf(p, hit, ts)
  }
  /** What is taken out of the sentence, and the endings it has. */
  const blank = (pat: string, text: string) => { const f = fit(pat, text); return f && [f.spans.map(([a, b]) => text.slice(a, b)).join('～'), f.tail?.join(' ')] }

  it('is taken out with its endings', () => {
    expect(blank('Noun に限る', '彼女に限ってそんなことはない。')).toEqual(['に限って', 'て'])
    expect(blank('～ざるを得ない', '彼は行かざるを得なかった。')).toEqual(['ざるを得なかった', 'た'])
    expect(blank('～かねる', '私には決めかねます。')).toEqual(['かねます', 'ます'])
    expect(blank('～かねる', '私には決めかねています。')).toEqual(['かねて', 'て'])
    expect(blank('～にくい', 'この道は歩きにくかった。')).toEqual(['にくかった', 'た'])
    expect(blank('～にくい', 'この道は歩きにくくない。')).toEqual(['にくくない', 'ない'])
    expect(blank('Verb ている', '本を読んでいました。')).toEqual(['でいました', 'ます た'])
    expect(blank('Verb ておく', '切符を買っておけばよかった。')).toEqual(['ておけば', 'ば'])
    expect(blank('Noun にします', '今日は魚にしましょう。')).toEqual(['にしましょう', 'ます う'])
    expect(blank('Verb 続ける', '仕事を続けなさい。')).toEqual(['続け', 'stem'])
  })
  it('is plain or polite as the sentence has it, whatever its title is', () => {
    expect(blank('Noun に限る', '夏はビールに限る。')).toEqual(['に限る', ''])
    expect(blank('Noun にします', '私はコーヒーにします。')).toEqual(['にします', 'ます'])
    expect(blank('～ことだ', '大切なのは続けることです。')).toEqual(['ことです', 'ます'])
    expect(blank('～ことだ', '大切なのは続けることでした。')).toEqual(['ことでした', 'ます た'])
    // a pattern that ends in ない is polite as the verb before it is, or as ありません
    expect(blank('～ざるを得ない', '彼は行かざるを得ません。')).toEqual(['ざるを得ません', 'ます'])
    expect(blank('～ざるを得ない', '彼は行かざるを得ませんでした。')).toEqual(['ざるを得ませんでした', 'ます た'])
    expect(blank('～しかない', '待つしかありません。')).toEqual(['しかありません', 'ます'])
    // and the copula's negative is its own
    expect(blank('～ことだ', 'それは恥ずかしいことではない。')).toEqual(['ことではない', 'ない'])
    expect(blank('～ことだ', 'それは恥ずかしいことではありません。')).toEqual(['ことではありません', 'ます ん'])
  })
  it('leaves the よう of a verb with the verb', () => {
    expect(blank('Verb ようと思う', '来年は日本に行こうと思います。')).toEqual(['と思います', 'ます'])
    expect(blank('Verb ようと思う', '早く寝ようと思った。')).toEqual(['と思った', 'た'])
    expect(fit('Verb ようと思う', '早く寝ようと思った。')!.trim).toBe(true)
  })
  it('is not asked where its form is not one the endings make', () => {
    expect(fit('Verb てくれる', '生きる意味を教えてくれ。')).toBeUndefined()        // told to: no ending says so
    expect(fit('Verb 続ける', '彼は走り続け、倒れた。')).toMatchObject({ tail: ['stem'], open: true })
  })
  it('says whether a clause is left open after it, and what the word before it takes', () => {
    expect(fit('Noun に限る', '彼女に限ってそんなことはない。')).toMatchObject({ open: true })
    expect(fit('～かねる', '私には決めかねています。')!.open).toBeUndefined()        // the て is taken up by いる
    expect(fit('Verb ておく', '切符を買っておけば、間に合った。')).toMatchObject({ open: true, te: { te: true, ta: true, voiced: false } })
    expect(fit('Verb ておく', '切符を買っておけばよかった。')!.open).toBeUndefined()   // ばよかった is one thing said
    expect(fit('Verb 続ける', '仕事を続けなければならない。')).toMatchObject({ tail: ['ない', 'ば'] })
    expect(fit('Verb 続ける', '仕事を続けなければならない。')!.open).toBeUndefined()
    expect(fit('Verb ている', '本を読んでいました。')!.te).toEqual({ te: true, ta: true, voiced: true })
    expect(fit('～かねる', '私には決めかねます。')).toMatchObject({ short: false })
    expect(fit('～ざるを得ない', '彼は行かざるを得なかった。')).toMatchObject({ short: true })
    expect(fit('～ざるを得ない', '彼は行かざるを得なかった。')!.te).toBeUndefined()   // 行か takes neither て nor た
  })

  it('gives another pattern the same endings', () => {
    const into = (d: string, f: Fit) => offerAs(pattern(d), f)?.as
    const past = fit('～ざるを得ない', '彼は行かざるを得なかった。')!
    expect(into('～かねる', past)).toBe('かねた')
    expect(into('～しかない', past)).toBe('しかなかった')
    expect(into('～ことだ', past)).toBe('ことだった')
    expect(into('～にくい', past)).toBe('にくかった')
    expect(into('Noun にします', past)).toBe('にした')                              // as plain as the pattern is there
    expect(into('Noun をよそに', past)).toBeUndefined()                             // does not inflect
    expect(into('Verb ている', past)).toBeUndefined()                               // 行か does not take て
    const polite = fit('～かねる', '私には決めかねます。')!
    expect(into('～ざるを得ない', polite)).toBe('ざるを得ません')
    expect(into('～しかない', polite)).toBe('しかありません')
    expect(into('～ことだ', polite)).toBe('ことです')
    expect(into('～にくい', polite)).toBe('にくいです')
    expect(into('Noun に限る', polite)).toBe('に限ります')
    expect(into('Verb ている', polite)).toBe('ています')                            // 決め takes て
    const te = fit('～かねる', '私には決めかねています。')!
    expect(into('～ざるを得ない', te)).toBe('ざるを得なくて')
    expect(into('Verb 続ける', te)).toBe('続けて')
    expect(into('Noun をよそに', te)).toBeUndefined()                               // before いる only a verb will do
    expect(into('Noun をよそに', fit('Noun に限る', '彼女に限ってそんなことはない。')!)).toBe('をよそに')
    // after 読ん, て is で; and the passive is the sentence's own, not an ending to hand on
    const read = fit('Verb ている', '本を読んでいました。')!
    expect(into('Verb ておく', read)).toBe('でおきました')
    expect(into('Verb てくれる', read)).toBe('でくれました')
    expect(offerAs(pattern('～かねる'), { ...past, tail: ['られる', 'ない'] })?.as).toBe('かねない')
    // without the よう a verb is in, only others that begin with it will do
    expect(into('～かねる', fit('Verb ようと思う', '早く寝ようと思った。')!)).toBeUndefined()
  })
  it('gives nothing but the title where the pattern is as its title has it', () => {
    const base = fit('Noun に限る', '夏はビールに限る。')!
    expect(offerAs(pattern('～かねる'), base)).toEqual({ as: 'かねる', plain: true })
    expect(offerAs(pattern('Noun にします'), base)).toEqual({ as: 'にする', plain: false })
    expect(offerAs(pattern('Noun をよそに'), base)).toEqual({ as: 'をよそに', plain: true })
  })
})

describe('furigana from the tokeniser', () => {
  it('is over the kanji and not the kana around them', () => {
    expect(withFurigana(tokenise('取り組む'))).toBe('[取|と]り[組|く]む')
    expect(withFurigana(tokenise('お金を払いました。'))).toBe('お[金|かね]を[払|はら]いました。')
    expect(plain(withFurigana(tokenise('経済危機をよそに、彼は高級な車を買った。')))).toBe('経済危機をよそに、彼は高級な車を買った。')
  })
})
