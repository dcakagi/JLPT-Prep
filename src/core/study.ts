import { fit, observe, pKnown, type Placement } from './placement.ts'
import { KANJI, WORD, type Ask, type Sched } from './queue.ts'
import { answer, credit, found, meet, status, type Grade } from './srs.ts'

/** What a learner is studying: the queue's state, and for each kind the answers its level is fitted to. */
export type Study = Sched & { places: [Placement, Placement, Placement] }

/** An answer: the meaning right or not, and the reading (or, for grammar, the usage) right or not. For an item
 * with one memory the second is not looked at. grade: how well what was right was known, as the learner says once
 * they have seen the card (srs.ts, Grade); unset, easy. */
export type Result = { meaning: boolean; other: boolean; grade?: Grade }

/** An answer as it counts: what the learner says was a guess is not known, and counts as missed. */
export const counted = (r: Result): Result => r.grade === 'hard' ? { meaning: false, other: false } : r

/** The chance of guessing one question of a first quiz right: one among 4 choices. An item with two memories is
 * asked two, so all right by guessing is that squared. */
export const GUESS = 1 / 4

/** After the first quiz of an item never seen: its level learns from the answer, and the item gets its card.
 * `rnd` in [0, 1) spreads the memories of what was found known. own: the learner chose the item, so the level
 * does not learn from it (see mark). Returns the items whose cards changed. */
export function first(st: Study, i: number, given: Result, now: number, rnd: number, g1 = GUESS, own = false): number[] {
  const k = st.deck.kind[i], two = !!st.deck.two[i], x = st.deck.x[i], r = counted(given)
  const p = pKnown(x, st.fits[k])
  if (!own) {
    observe(st.places[k], x, r.meaning && (r.other || !two), two ? g1 * g1 : g1)
    st.fits[k] = fit(st.places[k])
  }
  st.cards[i] = meet(now, two, r.meaning, r.other, p, g1, rnd, r.grade === 'medium')
  return [i]
}

/** After a question about a card.
 *
 * Asked by itself, the card moves by the answer. If it is a word, the known kanji in it are credited: the reading
 * right shows they were read, and all right that they were understood. A miss counts against the word alone, as
 * nothing says which kanji it was; and so does a word known only from the choices, which shows no reading recalled.
 *
 * A kanji asked through a word (via): the word's card moves by the answer; the kanji's does only if all was right.
 * After a miss the word is no longer known, so the kanji is next asked through another word, or by itself. */
export function review(st: Study, a: Ask, given: Result, now: number): number[] {
  const { cards, deck } = st, r = counted(given), shaky = r.grade === 'medium'
  const w = a.via ?? a.i, c = cards[w]
  if (!c) return []
  const changed = [w]
  cards[w] = answer(c, r.meaning, r.other, now, shaky)
  if (deck.kind[w] !== WORD) return changed
  const all = r.meaning && (r.other || !c.r)
  for (const k of deck.parts[w] ?? []) {
    const kc = cards[k]
    if (!kc || deck.kind[k] !== KANJI) continue
    if (k === a.i && a.via !== undefined) {
      if (all) { cards[k] = answer(kc, true, true, now, shaky); changed.push(k) }
    } else if (status(kc) === 'known' && c.r && r.other && !shaky) {
      let n = credit(kc, 'r', now)
      if (all) n = credit(n, 'm', now)
      cards[k] = n
      changed.push(k)
    }
  }
  return changed
}

/** Said outright by the learner, not found by a quiz: this item is known, or it is not. What is known gets a memory
 * as long as the level allows for what is surely known; what is not is ten minutes old, and so is asked soon.
 * asked: the app had put the item before the learner (a kanji of a word it asked), so the level learns from it as
 * from a quiz that cannot be guessed. What the learner looked up and marked is their own choice of items, not a
 * sample of what they know: were a few hard items marked as known to raise the level, everything easier would be
 * taken as known with them, and never asked. */
export function mark(st: Study, i: number, known: boolean, now: number, rnd: number, asked = false): number[] {
  const k = st.deck.kind[i], two = !!st.deck.two[i]
  if (asked) {
    observe(st.places[k], st.deck.x[i], known, 0)
    st.fits[k] = fit(st.places[k])
  }
  st.cards[i] = meet(now, two, known, known, known ? 1 : 0, 0, rnd)
  return [i]
}

/** How long, in days, the memory of an item would be taken to last if its first quiz were right now. */
export const wouldLast = (st: Study, i: number) => found(pKnown(st.deck.x[i], st.fits[st.deck.kind[i]]), st.deck.two[i] ? GUESS * GUESS : GUESS)
