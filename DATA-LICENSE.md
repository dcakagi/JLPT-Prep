# Study data: sources and licences

The files under `data/built` are built by `scripts/build-data.ts` from the sources below, at the versions recorded
in `data/lock.json`. As a whole they are licensed
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): you may share and adapt them if you credit the
sources and keep the same licence. The code that builds and shows them is MIT (see `LICENSE`).

There is no official JLPT word, kanji or grammar list: the test's organisers have published none since 2010. Every
level in this data is a community estimate.

| What | Source | Licence |
|---|---|---|
| Words: readings, meanings, parts of speech | [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html), © Electronic Dictionary Research and Development Group, through [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) | [CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html) |
| Kanji: readings, meanings, stroke counts, grades | [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project), © Electronic Dictionary Research and Development Group, through jmdict-simplified | CC BY-SA 4.0 |
| Kanji levels | [kanji-data](https://github.com/davidluzgouveia/kanji-data) by David Gouveia (the `jlpt_new` field) | MIT; KANJIDIC-derived data CC BY-SA |
| Word levels | [yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab) by Stephen Kraus, from [Jonathan Waller's JLPT lists](https://www.tanos.co.uk/jlpt/) | CC BY-SA 4.0; Waller's lists CC BY |
| Word and kanji frequency | [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer (the `large_ja` list) | Data CC BY-SA 4.0 |
| Example sentences, their translations and furigana; which sentence has which word | [Tatoeba](https://tatoeba.org): its sentences, links, transcriptions and the sentence index made for [WWWJDIC](https://www.edrdg.org/wiki/index.php/Sentence-Dictionary_Linking) | [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/) |
| Stroke order and components of kanji | [KanjiVG](https://kanjivg.tagaini.net) © Ulrich Apel | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Grammar patterns: their names, levels, explanations, how they are formed, and the examples written for each lesson | [hanabira.org](https://hanabira.org), from its [content repository](https://github.com/tristcoil/hanabira.org-japanese-content) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| More example sentences for grammar patterns, with their translations | [Japanese-English Bilingual Corpus of Wikipedia's Kyoto Articles](https://alaginrc.nict.go.jp/WikiCorpus/index_E.html), version 2.01, by the National Institute of Information and Communications Technology (NICT), from articles of the Japanese Wikipedia | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |

Each sentence is kept with its Tatoeba number, and the app links it to its page there, where its authors are
named. Sentences are shown as written; only the choice among them is this project's.

A grammar pattern's real sentences are Tatoeba's too, found by this project's own search (below). Where Tatoeba
has fewer than five for a pattern, the rest are looked for in the Kyoto corpus: each of those is kept with the
title of its Wikipedia article (as of June 2008), and the app links it there. Where fewer than three are found in
all, the pattern keeps the examples hanabira.org wrote for its lesson; the app shows those under their own
heading, with a link to hanabira.org.

NICT asks for this notice: the example sentences from the Kyoto corpus used in this data contain English contents
which is translated by the National Institute of Information and Communications Technology (NICT) from Japanese
sentences on Wikipedia. Our use of this data is licensed by the Creative Commons Attribution-Share-Alike License
3.0. Please refer to http://creativecommons.org/licenses/by-sa/3.0/ or http://alaginrc.nict.go.jp/WikiCorpus/ for
details.

## What was changed

The data is not a copy of any source. Words are joined across sources by JMdict entry number; rows of the lists
that differ only in kana are merged; spellings JMdict marks as rare are replaced by the usual one; glosses are
shortened for the quiz; a few rows are corrected or left out by hand (`data/overrides`). Stroke paths are rounded
to a tenth of a unit, and only the first level of a kanji's components is kept.

Grammar lessons that name the same pattern are merged into one, at the easiest of their levels; a pattern's short
meaning is the glosses quoted in its lesson's explanation. The sentences shown for a pattern are found by splitting
every Tatoeba sentence into words with [kuromoji](https://github.com/takuyaa/kuromoji.js) and its IPA dictionary,
and looking for the pattern's words in the forms and positions they take in the lesson's own examples. That
search goes by form, not sense, so a sentence may use the same words another way. The tokeniser and its
dictionary are used only while building: neither is part of the built data. The furigana on a lesson's own
examples is the tokeniser's, not a person's.

Of the Kyoto corpus only whole sentences that can stand by themselves are looked in (12 to 48 characters, without
brackets, lists or words in other scripts), each with the last of its three translations. Those kept are shown as
written, with the tokeniser's furigana.

`data/report.md` lists what each build merged, moved and left out, and what it found for each grammar pattern.
