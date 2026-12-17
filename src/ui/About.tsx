import { useEffect, useState } from 'react'
import type { Session } from '../store/session.ts'

const REPO = 'https://github.com/dcakagi/JLPT-Prep'

/** What the study data is made from, and under which licence each part is given. */
const SOURCES: [what: string, name: string, url: string, licence: string, version?: string][] = [
  ['Words: readings, meanings, parts of speech', 'JMdict, © Electronic Dictionary Research and Development Group', 'https://www.edrdg.org/jmdict/j_jmdict.html', 'CC BY-SA 4.0', 'jmdict'],
  ['Kanji: readings, meanings, stroke counts, grades', 'KANJIDIC2, © Electronic Dictionary Research and Development Group', 'https://www.edrdg.org/wiki/index.php/KANJIDIC_Project', 'CC BY-SA 4.0', 'kanjidic'],
  ['Example sentences, translations and furigana', 'Tatoeba, and the sentence index made for WWWJDIC', 'https://tatoeba.org', 'CC BY 2.0 FR', 'tatoeba'],
  ['Grammar patterns, their explanations and lesson examples', 'hanabira.org', 'https://hanabira.org', 'CC BY 4.0', 'hanabira'],
  ['More example sentences for the grammar of written Japanese', 'Japanese-English Bilingual Corpus of Wikipedia’s Kyoto Articles, NICT', 'https://alaginrc.nict.go.jp/WikiCorpus/index_E.html', 'CC BY-SA 3.0', 'kyoto'],
  ['Stroke order and components of kanji', 'KanjiVG, © Ulrich Apel', 'https://kanjivg.tagaini.net', 'CC BY-SA 3.0', 'kanjivg'],
  ['Word levels', 'yomitan-jlpt-vocab by Stephen Kraus, from Jonathan Waller’s JLPT lists', 'https://github.com/stephenmk/yomitan-jlpt-vocab', 'CC BY-SA 4.0'],
  ['Kanji levels', 'kanji-data by David Gouveia', 'https://github.com/davidluzgouveia/kanji-data', 'MIT'],
  ['How common words and kanji are', 'wordfreq by Robyn Speer', 'https://github.com/rspeer/wordfreq', 'CC BY-SA 4.0'],
]

/** Whether this device holds the app for use offline: undefined until that is known. */
function useOffline(): boolean | undefined {
  const [kept, setKept] = useState<boolean>()
  useEffect(() => {
    if (!('serviceWorker' in navigator)) { setKept(false); return }
    let live = true
    navigator.serviceWorker.getRegistration().then(reg => { if (live) setKept(!!reg?.active) }, () => { if (live) setKept(false) })
    return () => { live = false }
  }, [])
  return kept
}

/** What the app is, where its data comes from, and what it does with the learner's. */
export function About({ s }: { s: Session }) {
  const { built, src } = s.data.index, [nk, nw, ng] = [0, 1, 2].map(k => s.data.from[k + 1] - s.data.from[k])
  const kept = useOffline()
  return (
    <section className="panel about">
      <h1>About</h1>
      <p>
        A study tool for the Japanese Language Proficiency Test: {nk.toLocaleString('en')} kanji, {nw.toLocaleString('en')} words
        and {ng.toLocaleString('en')} grammar patterns from N5 to N1, each with example sentences from real text where there are any.
      </p>

      <h2>How it asks</h2>
      <ul className="says">
        <li>There are no due dates and no backlog. Each question is the one most worth asking now: something you are about to forget, or the most useful thing you have not met.</li>
        <li>What lies well below your level is taken as known and not asked. Your answers move that level, one for kanji, one for words and one for grammar.</li>
        <li>A right answer makes a memory last longer, the more so the closer it was to being forgotten. A wrong one brings the item back within minutes.</li>
        <li>After a right answer, say how well you knew it. Easy: you knew it. Medium: you knew it only from the choices, which is not recall, so its memory does not grow: it comes back after the same wait as last time, or within the day if it is new or still being learned. Hard: you guessed, and it counts as missed. Each button says when the item would come back.</li>
        <li>New and shaky items are asked by choice among four. Words you know are asked by typing their reading and meaning. Grammar patterns are asked by filling a blank in a real sentence, where they have enough of those.</li>
        <li>Kanji come just before the first word that needs them, and kanji you know are reviewed through the words they are in.</li>
        <li>Flashcards are a pile of your own, apart from all of this: what you flip there is not a question, and changes nothing that Learn asks. Put items in from their cards, or from a batch of suggestions; take them out once you know them. What you take out, or leave out of a batch, is not suggested again for three months.</li>
      </ul>

      <h2>Your progress</h2>
      <p>
        Everything you do here stays in this browser. Nothing is sent anywhere, and there is no account. That also means
        clearing the browser's data clears your progress, and Safari may do so by itself for a site left unused for some
        weeks unless the app is on your home screen. Export a backup now and then (Settings): the same file moves
        progress between a phone and a computer.
      </p>
      <p className="muted small" role="status">
        {kept === undefined ? '' : kept
          ? 'This device holds the whole app and its data: it works offline.'
          : 'This browser is not keeping the app for offline use (private browsing, or no support for it).'}
        {' '}To install it on a phone, open the browser's share or menu button and choose “Add to Home Screen”.
      </p>

      <h2>Where the data comes from</h2>
      <p className="muted small">
        There is no official list of what each JLPT level covers: the organisers have published none since 2010. The levels
        here are estimates made by others, and the test may well ask for things beyond them.
      </p>
      <ul className="sources">
        {SOURCES.map(([what, name, url, licence, v]) => (
          <li key={what}>
            <span>{what}</span>
            <span className="muted small"><a href={url} target="_blank" rel="noreferrer">{name}</a> · {licence}{v && src[v] ? ` · ${src[v]}` : ''}</span>
          </li>
        ))}
      </ul>
      <p className="muted small">
        The data was put together on {built}. As a whole it is given under CC BY-SA 4.0; every sentence links to its page at
        Tatoeba, where its authors are named, or to the Wikipedia article it is a sentence of. Which real sentences show
        a grammar pattern is found by machine (with
        the <a href="https://github.com/takuyaa/kuromoji.js" target="_blank" rel="noreferrer">kuromoji</a> tokeniser), by
        form and not by sense, so some are not good examples: flag those, and they are not shown again. The furigana
        on Wikipedia's sentences and on lesson examples is that machine's too, and now and then wrong. The grammar
        explanations are hanabira.org's, and may contain mistakes.
      </p>
      <p className="muted small">
        The example sentences marked Wikipedia used in this service contain English contents which is translated by the
        National Institute of Information and Communications Technology (NICT) from Japanese sentences on Wikipedia.
        Our use of this data is licensed by the Creative Commons Attribution-Share-Alike License 3.0. Please refer
        to <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">creativecommons.org/licenses/by-sa/3.0</a> or <a href="https://alaginrc.nict.go.jp/WikiCorpus/index_E.html" target="_blank" rel="noreferrer">alaginrc.nict.go.jp/WikiCorpus</a> for details.
      </p>

      <h2>The app</h2>
      <p className="muted small">
        Free and open source (MIT): <a href={REPO} target="_blank" rel="noreferrer">source code</a>, with the full
        list of <a href={`${REPO}/blob/main/DATA-LICENSE.md`} target="_blank" rel="noreferrer">sources and licences</a>.
        Its memory model, question queue and answer checking are adapted
        from <a href="https://github.com/stared/kanly" target="_blank" rel="noreferrer">kanly</a> by Piotr Migdał (MIT).
      </p>
    </section>
  )
}
