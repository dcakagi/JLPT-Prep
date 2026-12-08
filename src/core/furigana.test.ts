import { describe, expect, it } from 'vitest'
import { pieces, plain } from './furigana.ts'

describe('furigana', () => {
  it('reads a reading for each character, or one for all', () => {
    expect(pieces('すぐに[戻|もど]ります。')).toEqual([{ base: 'すぐに', at: 0 }, { base: '戻', ruby: 'もど', at: 3 }, { base: 'ります。', at: 4 }])
    expect(pieces('[場所|ば|しょ]')).toEqual([{ base: '場', ruby: 'ば', at: 0 }, { base: '所', ruby: 'しょ', at: 1 }])
    expect(pieces('[今日|きょう|]は[大人|おとな]')).toEqual([{ base: '今日', ruby: 'きょう', at: 0 }, { base: 'は', at: 2 }, { base: '大人', ruby: 'おとな', at: 3 }])
  })
  it('keeps what is not furigana as it is', () => {
    expect(plain('[１９７２年|せんきゅうひゃくななじゅうにねん]に、[A|えー]')).toBe('１９７２年に、A')
    expect(plain('ここ[は')).toBe('ここ[は')
    expect(plain('')).toBe('')
  })
})
