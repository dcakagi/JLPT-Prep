import { expect, it } from 'vitest'
import { rng } from './fake.ts'
import { Phi, SCALE, fit, logPhi, observe, pKnown, place, restart } from './placement.ts'

it('ln Φ is right in the middle and far in the tail', () => {
  expect(Phi(0)).toBeCloseTo(0.5, 6)
  expect(Phi(1.96)).toBeCloseTo(0.975, 3)
  expect(Phi(-1.96)).toBeCloseTo(0.025, 3)
  expect(logPhi(-10)).toBeCloseTo(-53.23, 1)
  expect(logPhi(-40)).toBeLessThan(-800)
  expect(Number.isFinite(logPhi(-40))).toBe(true)
})

it('with no answers the level is the one declared', () => {
  const f = fit(place(1300))
  expect(f.mu).toBeCloseTo(1300, 0)
  expect(f.T).toBeGreaterThan(150)
  expect(f.T).toBeLessThan(260)
  expect(pKnown(1300, f)).toBeCloseTo(0.5, 2)
  expect(pKnown(300, f)).toBeGreaterThan(0.999)
  expect(pKnown(2100, f)).toBeLessThan(0.001)
})

/** A learner who knows the item at x with chance Φ((μ − x) / T), asked about the items nearest the fitted edge. */
function learn(mu: number, T: number, start: number, answers: number, g: number, seed = 3) {
  const rand = rng(seed), p = place(start)
  for (let i = 0; i < answers; i++) {
    const f = fit(p), x = Math.max(0, Math.min(SCALE, f.mu + (rand() - 0.5) * 3 * f.T))
    const knows = rand() < Phi((mu - x) / T)
    observe(p, x, knows ? rand() > 0.03 : rand() < g, g)
  }
  return fit(p)
}

it('finds where a learner stands from their answers, whatever level they declared', () => {
  for (const [mu, T, start] of [[1300, 150, 1300], [1300, 150, 900], [1700, 300, 1300], [600, 100, 1300]]) {
    const f = learn(mu, T, start, 150, 1 / 16)
    expect(Math.abs(f.mu - mu), `μ ${mu} from ${start}`).toBeLessThan(150)
    expect(f.T / T, `T ${T}`).toBeGreaterThan(0.4)
    expect(f.T / T, `T ${T}`).toBeLessThan(2.5)
  }
  // one question among four says less than two: still found, more slowly
  expect(Math.abs(learn(1300, 150, 900, 250, 1 / 4).mu - 1300)).toBeLessThan(200)
})

it('a right answer far above the level moves it less the likelier it was a guess; a miss far below moves it down', () => {
  const guess = place(1300), sure = place(1300), miss = place(1300)
  observe(guess, 2000, true, 1 / 4)
  observe(sure, 2000, true, 0)
  observe(miss, 600, false, 1 / 16)
  expect(fit(guess).mu - 1300).toBeGreaterThan(0)
  expect(fit(guess).mu - 1300).toBeLessThan(150)
  expect(fit(sure).mu).toBeGreaterThan(fit(guess).mu + 100)
  expect(fit(miss).mu).toBeLessThan(1250)
})

it('a new declared level moves the prior and keeps the answers', () => {
  const p = place(1300)
  for (let i = 0; i < 40; i++) observe(p, 800 + 20 * i, i < 20, 1 / 16)   // knows up to about 1200
  const moved = restart(p, 300)
  expect(moved.n).toBe(40)
  expect(fit(moved).mu).toBeGreaterThan(900)             // the answers outweigh the declaration
  expect(fit(moved).mu).toBeLessThan(fit(p).mu)
})
