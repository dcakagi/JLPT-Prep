import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fit, loadKyoto, sentences, untar } from './kyoto.ts'

const EN = 'A translation of the sentence.'
const article = (title: string, rows: [ja: string, first: string, last: string][]) => `<?xml version="1.0" encoding="UTF-8"?>
<art orl="ja" trl="en">
<inf>jawiki-20080607-pages-articles.xml</inf>
<tit>
<j>${title}</j>
<e type="trans" ver="1">Title</e>
<cmt></cmt>
<e type="check" ver="1">Title</e>
</tit>
<par id="1">
${rows.map(([ja, first, last], i) => `<sen id="${i + 1}">
<j>${ja}</j>
<e type="trans" ver="1">${first}</e>
<cmt></cmt>
<e type="trans" ver="2">${first}</e>
<cmt>修正なし</cmt>
<e type="check" ver="1">${last}</e>
<cmt>フィードバックに基づき翻訳を修正しました。</cmt>
</sen>`).join('\n')}
</par>
</art>
`

/** A tar file of some files, as tar writes it: a header of 512 bytes for each, and its bytes to a multiple of 512. */
function tar(files: [name: string, text: string][]): Buffer {
  const blocks: Buffer[] = []
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8'), head = Buffer.alloc(512)
    head.write(name, 0)
    head.write(data.length.toString(8).padStart(11, '0'), 124)
    head.write('0', 156)
    blocks.push(head, data, Buffer.alloc((512 - data.length % 512) % 512))
  }
  return Buffer.concat([...blocks, Buffer.alloc(1024)])
}

describe('the Kyoto corpus', () => {
  it('keeps the sentences that can be shown by themselves', () => {
    expect(fit('引退したとはいえ、政治的発言力は保っていた。', EN)).toBe(true)
    expect(fit('21世紀になって緩くなったとはいえ、校則は厳しい。', EN)).toBe(true)
    expect(fit('日本の水墨画を変えた。', EN)).toBe(false)                                    // too short to show how a pattern is used
    expect(fit('雪舟（せっしゅう）は号で、室町時代に活躍した水墨画家である。', EN)).toBe(false)      // a reading in brackets
    expect(fit('四条大宮交差点の南西の角にある地平の駅', EN)).toBe(false)                       // not a sentence
    expect(fit('日本の水墨画を一変させた。その後、明に渡った。', EN)).toBe(false)                // two sentences
    expect(fit('幾月になるのか、船上のことだから心配だなあ」と大そう喜んだ。', EN)).toBe(false)    // the end of a quotation
    expect(fit('- なお、飛び級することもあるとされている。', EN)).toBe(false)                    // a row of a list
    expect(fit('真台子・竹台子・及台子をはじめとして様々な種類がある。', EN)).toBe(false)         // a list
    expect(fit('諱は等楊、もしくは拙宗と号したとされている。', 'He was given the name "Toyo" or "Sesshu (拙宗)."')).toBe(false)   // a translation that needs the Japanese
    expect(fit('引退したとはいえ、政治的発言力は保っていた。', 'Retired')).toBe(false)
  })
  it('reads an article: its title, and each sentence with its last translation', () => {
    const xml = article('明六雑誌', [
      ['扱う範囲は総合学術誌を目指しただけあって広範であった。', 'A first try.', 'It dealt with a wide range of issues, as a general bulletin would.'],
      ['雑誌（ざっし）である。', 'A magazine.', 'It is a magazine.'],
      ['問題の解決を後世に託して終了したとも言えなくはない。', 'x', 'It can be said that it &quot;ended&quot; by leaving the problems to later generations &amp; others.'],
    ])
    expect(sentences(xml)).toEqual([
      { title: '明六雑誌', ja: '扱う範囲は総合学術誌を目指しただけあって広範であった。', en: 'It dealt with a wide range of issues, as a general bulletin would.' },
      { title: '明六雑誌', ja: '問題の解決を後世に託して終了したとも言えなくはない。', en: 'It can be said that it "ended" by leaving the problems to later generations & others.' },
    ])
    expect(sentences('<art><par></par></art>')).toEqual([])
  })
  it('reads them from the archive as it is downloaded', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kyoto-'))
    try {
      const file = path.join(dir, 'corpus.tar.gz')
      writeFileSync(file, gzipSync(tar([
        ['readme.txt', 'not an article'],
        ['BDS/BDS00001.xml', article('雪舟', [['その後は各地を旅して多くの作品を残したといわれている。', 'x', 'After that he is said to have travelled and left many works.']])],
        ['CLT/CLT00002.xml', article('日本酒', [['発酵にともなって放熱されるので温度上昇も著しいころである。', 'x', 'Heat is released as fermentation goes on, so the temperature rises.']])],
      ])))
      expect([...untar(file)].map(f => f.name)).toEqual(['readme.txt', 'BDS/BDS00001.xml', 'CLT/CLT00002.xml'])
      expect(loadKyoto(file).map(s => s.title)).toEqual(['雪舟', '日本酒'])
    } finally { rmSync(dir, { recursive: true }) }
  })
})
