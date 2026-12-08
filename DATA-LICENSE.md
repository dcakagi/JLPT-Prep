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

Sources still to come, as the features that use them are built: example sentences from
[Tatoeba](https://tatoeba.org) (CC BY 2.0 FR), stroke order from [KanjiVG](https://kanjivg.tagaini.net)
(CC BY-SA 3.0), grammar points from [hanabira.org](https://hanabira.org) (CC BY 4.0).

## What was changed

The data is not a copy of any source. Words are joined across sources by JMdict entry number; rows of the lists
that differ only in kana are merged; spellings JMdict marks as rare are replaced by the usual one; glosses are
shortened for the quiz; a few rows are corrected or left out by hand (`data/overrides`). `data/report.md` lists
what each build merged, moved and left out.
