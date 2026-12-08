import { expect, test } from 'vitest'
import { route } from './route'

test('the hash names a tab, and what follows it', () => {
  expect(route('')).toEqual({ tab: 'learn', rest: '' })
  expect(route('#browse')).toEqual({ tab: 'browse', rest: '' })
  expect(route('#browse/w/n1')).toEqual({ tab: 'browse', rest: 'w/n1' })
  expect(route('#nothing/here')).toEqual({ tab: 'learn', rest: 'here' })
  expect(route('#browse/' + encodeURIComponent('k:幕'))).toEqual({ tab: 'browse', rest: 'k:幕' })
  expect(route('#browse/100%')).toEqual({ tab: 'browse', rest: '100%' })
})
