import { expect, it } from 'vitest'
import { readKanjiVG, shorter } from './kanjivg.ts'

const xml = `
<kanji id="kvg:kanji_05e55">
<g id="kvg:05e55" kvg:element="幕">
	<g id="kvg:05e55-g1" kvg:element="莫" kvg:position="top" kvg:phon="莫">
		<g id="kvg:05e55-g2" kvg:element="艹" kvg:variant="true" kvg:original="艸" kvg:position="top">
			<path id="kvg:05e55-s1" kvg:type="㇐" d="M21.5,18.06c3,0.57,5.48,0.35,8.11,0.16"/>
		</g>
	</g>
	<g id="kvg:05e55-g3" kvg:position="bottom">
		<g id="kvg:05e55-g4" kvg:element="日"><path id="kvg:05e55-s4" d="M31.02,29.46c0.83,0.83,1.34,1.91,1.44,2.49"/></g>
		<g id="kvg:05e55-g5" kvg:element="莫" kvg:part="2"><path id="kvg:05e55-s8" d="M 20,60 c -0.04,1"/></g>
		<g id="kvg:05e55-g6" kvg:element="巾"><path id="kvg:05e55-s9" d="M1,1"/></g>
	</g>
</g>
</kanji>
<kanji id="kvg:kanji_04e00"><g id="kvg:04e00" kvg:element="一"><path d="M11,54.25c3.19,0.62,6.25,0.75,9.73,0.5"/></g></kanji>`

it('reads the strokes in order, and the components once each', () => {
  const got = readKanjiVG(xml, new Set(['幕', '一', '無']))
  expect(got.get('幕')!.strokes).toHaveLength(4)
  expect(got.get('幕')!.strokes[0]).toBe('M21.5,18.1c3,.6,5.5,.4,8.1,.2')
  expect(got.get('幕')!.parts).toEqual(['莫', '日', '巾'])
  expect(got.get('一')).toEqual({ strokes: ['M11,54.3c3.2,.6,6.3,.8,9.7,.5'], parts: [] })
  expect(got.has('無')).toBe(false)
})

it('shortens a path without changing its commands', () => {
  expect(shorter('M 20,60 c -0.04,1')).toBe('M20,60c0,1')
  expect(shorter('M10.25,10.75')).toBe('M10.3,10.8')
  // numbers run together stay apart
  expect(shorter('c3-0.04,1.96.52')).toBe('c3 0,2 .5')
  expect(shorter('M 20 60 l 5.04 5')).toBe('M20 60l5 5')
  expect(shorter('c0.5-0.57,1,2')).toBe('c.5-.6,1,2')
})
