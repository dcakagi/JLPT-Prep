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

Each sentence is kept with its Tatoeba number, and the app links it to its page there, where its authors are
named. Sentences are shown as written; only the choice among them is this project's.

Still to come, as the feature that uses it is built: grammar points from [hanabira.org](https://hanabira.org)
(CC BY 4.0).

## What was changed

The data is not a copy of any source. Words are joined across sources by JMdict entry number; rows of the lists
that differ only in kana are merged; spellings JMdict marks as rare are replaced by the usual one; glosses are
shortened for the quiz; a few rows are corrected or left out by hand (`data/overrides`). Stroke paths are rounded
to a tenth of a unit, and only the first level of a kanji's components is kept. `data/report.md` lists
what each build merged, moved and left out.
