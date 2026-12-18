// End to end, in a real browser, against the production build: `npm run build`, then `npm run e2e`.
// Needs Playwright where Node finds it (it is not a dependency of the app).
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { plain } from '../src/core/furigana.ts'
import { romaji } from '../src/core/romaji.ts'
import { bare } from '../src/quiz/cloze.ts'

const { chromium } = createRequire(import.meta.url)('playwright')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'e2e/out')
mkdirSync(out, { recursive: true })
const URL = 'http://localhost:5211/'
const only = process.argv[2]

// vite itself and not through npx, so that stopping it stops the server and nothing is left on its port; and if
// it cannot start (the port is taken), that is said, and nothing is checked against whatever else is there
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview'], { cwd: root, stdio: 'pipe' })
let over = false
server.on('exit', () => { if (!over) { console.error('the preview server stopped: is something else on its port?'); process.exit(1) } })
// however this ends, by an error nothing caught too, the server goes with it
process.on('exit', () => server.kill())
const up = async () => {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(URL)).ok) return } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('the preview server did not start')
}

/** What the app keeps in the browser under a name. A read waits for what is being written there, so after it the
 * page can be left without losing that. */
const stored = (page, key) => page.evaluate(key => new Promise((done, fail) => {
  const open = indexedDB.open('jlpt-prep')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const get = open.result.transaction('kv').objectStore('kv').get(key)
    get.onsuccess = () => { open.result.close(); done(get.result) }
    get.onerror = () => fail(get.error)
  }
}), key)

/** Every card kept in the browser, by the item's name. */
const cardsNow = page => page.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('jlpt-prep')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const store = open.result.transaction('cards').objectStore('cards'), keys = store.getAllKeys(), values = store.getAll()
    values.onsuccess = () => { open.result.close(); done(Object.fromEntries(keys.result.map((k, i) => [k, values.result[i]]))) }
    values.onerror = () => fail(values.error)
  }
}))

let failed = 0
const check = (ok, what) => { console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`); if (!ok) failed++ }

// The page does not say which choice is right before one is chosen: the answers are looked up in the data.
const index = JSON.parse(readFileSync(path.join(root, 'data/built/index.json'), 'utf8'))
const kanji = [...index.k.ch]
function rights(form, kind) {
  const out = new Set()
  if (kind === 'g') out.add(index.g.g[index.g.pat.indexOf(form)])
  else if (kind === 'k') {
    const row = kanji.indexOf(form)
    out.add(index.k.g[row])
    out.add([index.k.on[row].split(',')[0], index.k.kun[row].split(',')[0].replace(/\.(.+)$/, '($1)')].filter(Boolean).join('\u3000'))
  } else index.w.f.forEach((f, row) => { if (f === form) { out.add(index.w.g[row]); for (const r of index.w.r[row].split('|')) out.add(r) } })
  return out
}

// A pattern asked by its use is not named: what fills a blank is looked up by the sentence around it. It is the
// pattern as the sentence has it (に限って for に限る), and `named` says which pattern that is.
// inflected: a pattern every sentence of which has it in another form than its title, to see such a question.
const fills = new Map(), named = new Map()
let inflected
{
  let row = 0
  for (const file of readdirSync(path.join(root, 'data/built')).filter(f => f.startsWith('g-')).sort())
    for (const item of JSON.parse(readFileSync(path.join(root, 'data/built', file), 'utf8'))) {
      const pat = index.g.pat[row++]
      if (!item.cf) continue
      const taken = []
      item.ex.forEach(([ja, , , ...marks], k) => {
        if (!item.cf[k]) return
        const full = plain(ja), cut = []
        let text = full
        for (let j = marks.length - 2; j >= 0; j -= 2) { cut.unshift(full.slice(marks[j], marks[j + 1])); text = text.slice(0, marks[j]) + '＿' + text.slice(marks[j + 1]) }
        fills.set(text, cut.join('～'))
        named.set(text, bare(pat))
        taken.push(cut.join('～'))
      })
      if (!inflected && index.g.l[row - 1] <= '3' && taken.every(t => !bare(pat).split(' / ').includes(t) && /(?:て|た|ます)$/.test(t))) inflected = pat
    }
}
/** The sentence asked with, its blanks as ＿, without furigana; nothing if the question is not one with a blank. */
const blankNow = page => page.locator('.step.use:not(.past) .blank .furi').evaluateAll(els => els.map(el => {
  const copy = el.cloneNode(true)
  copy.querySelectorAll('rt').forEach(rt => rt.remove())
  copy.querySelectorAll('.gap').forEach(g => g.replaceWith('＿'))
  return copy.textContent
})[0])
/** A question is on the screen: what is asked about, or the sentence to fill. */
const ready = page => page.locator('.prompt, .blank').first().waitFor()
/** What tells one question from another, before it is answered. */
const question = page => page.locator('.prompt, .blank .ja').first().innerText()

const rowsOf = form => index.w.f.flatMap((f, row) => f === form ? [row] : [])
const typedNow = page => page.locator('form.typed').count().then(n => n > 0)

/** Answers a question that is typed. how.roman: the reading in romaji; how.reading, how.meaning: typed in place
 * of the right one. */
async function type(page, form, right, how = {}) {
  if (!right) { await page.getByRole('button', { name: "Don't know" }).click(); return }
  // of two words written the same the page does not say which it asks: the first is tried, then the next
  for (const row of rowsOf(form)) {
    const reading = index.w.r[row].split('|')[0]
    if (reading) await page.getByLabel('Reading, in kana or romaji').fill(how.reading ?? (how.roman ? romaji(reading) : reading))
    await page.getByLabel('Meaning, in English').fill(how.meaning ?? index.w.g[row].split(';')[0])
    await page.getByLabel('Meaning, in English').press('Enter')
    if (await page.locator('.after').count()) return
  }
}

/** Answers the question on screen: rightly when `right`, else "don't know". Returns what was asked. */
async function answer(page, right, how) {
  // a pattern asked by its use: the blank first, and the pattern is shown once it is filled
  const sentence = await blankNow(page)
  if (sentence !== undefined) {
    const step = page.locator('.step.use:not(.past)'), fill = fills.get(sentence)
    const options = await step.locator('.opt:not(.dunno) span').allInnerTexts(), at = options.indexOf(fill)
    if (right && at < 0) check(false, `no right choice for ${sentence} among ${options.join(' | ')} (${fill})`)
    if (right && at >= 0) await step.locator('.opt:not(.dunno)').nth(at).click()
    else await step.locator('.opt.dunno').click()
    await page.locator('.prompt').waitFor()
  }
  const prompt = page.locator('.prompt')
  const form = await prompt.innerText(), ok = rights(form, await prompt.evaluate(el => el.classList.contains('kanji') ? 'k' : el.classList.contains('pattern') ? 'g' : 'w'))
  if (await typedNow(page)) { await type(page, form, right, how); return form }
  while (await page.locator('.after').count() === 0) {
    const step = page.locator('.step:not(.past)')
    if (!right) { await step.locator('.opt.dunno').click(); continue }
    const options = await step.locator('.opt:not(.dunno) span').allInnerTexts()
    const at = options.findIndex(o => ok.has(o))
    if (at < 0) { check(false, `no right choice for ${form} among ${options.join(' | ')}`); await step.locator('.opt.dunno').click() }
    else await step.locator('.opt:not(.dunno)').nth(at).click()
  }
  return form
}

async function run(name, viewport, fn) {
  if (only && only !== name) return
  console.log(`\n${name}`)
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'en-US' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  try { await fn(page, context) } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`); await page.screenshot({ path: path.join(out, `${name}-failed.png`) }) }
  check(errors.length === 0, `no errors in the console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`)
  await browser.close()
}

const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true })

/** A learner takes some seconds over a question, and what was missed comes back after minutes: the page's clock is
 * moved on by hand, so that the run takes seconds. */
const think = (page, seconds = 9) => page.clock.fastForward(seconds * 1000)

/** From the answer of a word: its sentences, and the card of one of its kanji looked up and closed again.
 * Returns whether this answer had what is needed to try. */
async function lookUp(page, tag) {
  if (await page.locator('.answer .parts button').count() === 0) return false
  await page.locator('.answer .examples li').first().waitFor({ timeout: 3000 }).catch(() => {})
  if (await page.locator('.answer .examples li').count() === 0) return false
  check(await page.locator('.answer .examples mark').count() > 0, 'a word\'s sentences mark the word')
  check(await page.locator('.answer .examples a.src').first().getAttribute('href').then(h => /^https:\/\/tatoeba\.org\/sentences\/show\/\d+$/.test(h)), 'each sentence links to its source')
  const ja = page.locator('.answer .examples .ja').first(), ruby = () => ja.locator('rt').count(), few = await ruby()
  await ja.click()
  check(await ruby() >= few && await ruby() > 0, 'a tap on a sentence shows all its furigana')
  await shot(page, `${tag}-word`)
  await ja.click()
  check(await ruby() === few, 'and another hides it again')

  const ch = await page.locator('.answer .parts button .ch').first().innerText()
  await page.locator('.answer .parts button').first().click()
  const sheet = page.locator('.sheet')
  await sheet.locator('.strokes .ink path').first().waitFor()
  check((await sheet.locator('.answer .form').innerText()) === ch, 'a kanji of a word opens as a card')
  check(await sheet.locator('.strokes .ink path').count() === index.k.sc[kanji.indexOf(ch)], 'with every stroke drawn')
  // the strokes are drawn one after another: each is waiting or moving, and all are there at the end
  const drawing = await sheet.locator('.strokes .ink path').evaluateAll(ps => ps.map(p => p.getAnimations().length))
  check(drawing.every(n => n === 1), 'one stroke after another')
  await sheet.locator('.strokes .ink path').evaluateAll(ps => ps.forEach(p => p.getAnimations().forEach(a => a.finish())))
  check(await sheet.locator('.strokes .ink path').evaluateAll(ps => ps.every(p => parseFloat(getComputedStyle(p).strokeDashoffset) === 0)), 'until the kanji is whole')
  await page.screenshot({ path: path.join(out, `${tag}-kanji.png`) })
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'the card fits the screen')
  if (await sheet.locator('.words button').count()) {
    await sheet.locator('.words button').first().click()
    await sheet.getByRole('button', { name: /Back/ }).click()
    check((await sheet.locator('.answer .form').innerText()) === ch, 'a word looked up from it leads back to it')
  }
  await page.keyboard.press('Escape')
  check(await sheet.count() === 0, 'Escape closes it')
  return true
}

/** Thirty days pass (in steps: the clock takes no more than 24 days at once). */
const monthOn = async page => { for (let d = 0; d < 3; d++) await page.clock.fastForward(10 * 86_400_000) }
/** On to the next question: by Next, or after a right answer by Easy, which takes its place. */
const goOn = async page => { await page.locator('.after .go').click(); await ready(page) }

/** Goes on, answering rightly, until a question is typed, about a word written like no other; false if none comes. */
async function untilTyped(page, most = 40) {
  for (let q = 0; q < most; q++) {
    if (await typedNow(page) && rowsOf(await page.locator('.prompt').innerText()).length === 1) return true
    await answer(page, true)
    await think(page)
    await goOn(page)
  }
  return false
}

/** A month on, words that were known come back, and are asked by typing. */
async function typed(page, tag) {
  await monthOn(page)
  check(await untilTyped(page), 'a month later, a word that was known is asked by typing')
  await shot(page, `${tag}-typed`)
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'the typed question fits the screen')

  // right, the reading in romaji and by keyboard alone: Enter from the reading to the meaning, to check, and on
  let form = await page.locator('.prompt').innerText(), row = rowsOf(form)[0], reading = index.w.r[row].split('|')[0]
  if (reading) {
    check(await page.getByLabel('Reading, in kana or romaji').evaluate(el => el === document.activeElement), 'the reading is where typing starts')
    await page.keyboard.type(romaji(reading))
    await page.keyboard.press('Enter')
  }
  check(await page.getByLabel('Meaning, in English').evaluate(el => el === document.activeElement), 'Enter moves on to the meaning')
  await page.keyboard.type(index.w.g[row].split(';')[0].toUpperCase())
  await page.keyboard.press('Enter')
  await page.locator('.after').waitFor()
  check(await page.locator('.verdict.good').count() === 1, `a reading in romaji and a meaning in capitals are right (${form}: ${reading && romaji(reading)})`)
  check(await page.locator('.typed .field.wrong').count() === 0 && await page.locator('.typed .field.right').count() > 0, 'each field shows how it was judged')
  await shot(page, `${tag}-typed-right`)
  await page.keyboard.press('Enter')
  await ready(page)
  check(await page.locator('.after').count() === 0, 'Enter goes on')

  // a meaning the check does not know, overruled
  check(await untilTyped(page), 'another comes')
  form = await page.locator('.prompt').innerText()
  await answer(page, true, { meaning: 'xyzzy' })
  await page.locator('.after').waitFor()
  check(await page.locator('.verdict.bad').count() === 1 && await page.locator('.typed .field.wrong').count() === 1, 'a meaning not in the dictionary is marked wrong')
  const ok = () => page.locator('.bar').innerText()
  await page.getByRole('button', { name: 'I was right' }).click()
  check(await page.locator('.verdict.good').count() === 1 && await page.locator('.typed .field.wrong').count() === 0, 'and "I was right" overrules it')
  check(/^\d+ (days?|months?|years?)$/.test(await page.locator('.grades .go .when').innerText()), `and the card is as if it had been right: ${await page.locator('.grades .go .when').innerText()}`)
  void ok
  await think(page)
  await goOn(page)

  // a reading missed: the kanji that may be why can be sent back
  let found = false
  for (let q = 0; q < 40 && !found; q++) {
    found = await typedNow(page) && rowsOf(await page.locator('.prompt').innerText()).length === 1 && index.w.r[rowsOf(await page.locator('.prompt').innerText())[0]] !== ''
    if (!found) { await answer(page, true); await think(page); await goOn(page) }
  }
  check(found, 'a typed word with a reading comes')
  await answer(page, true, { reading: 'ぬぬぬ' })
  await page.locator('.after').waitFor()
  check(/the reading was missed/.test(await page.locator('.verdict').innerText()), 'a reading missed is said to be')
  const suspect = page.locator('.tripped button').first()
  check(await suspect.count() === 1, 'the kanji of the word are offered as the cause')
  const ch = await suspect.innerText()
  await suspect.click()
  check(await suspect.isDisabled() && /asked by itself soon/.test(await page.locator('.tripped').innerText()), `one tap sends ${ch} back to be learned`)
  await shot(page, `${tag}-typed-missed`)
  // within the next questions, minutes on, it is asked by itself
  let back = false
  for (let q = 0; q < 12 && !back; q++) {
    await think(page, 40)
    await goOn(page)
    back = await page.locator('.prompt.kanji').count() === 1 && (await page.locator('.prompt').innerText()) === ch
    if (!back) await answer(page, true)
  }
  check(back, `and ${ch} is asked by itself soon after`)
  await answer(page, true)
  await goOn(page)
}

/** With only grammar switched on. A pattern with real sentences is asked by one of them, the pattern left out, and
 * then for its meaning; one without is asked for its meaning alone. Their cards have the sentences: real ones with
 * the pattern marked, or those written for the lesson where real ones are few. A sentence can be flagged and a
 * pattern hidden. */
async function grammar(page, tag) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  await page.goto(URL + '#settings')
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  await page.getByLabel('Kanji', { exact: true }).uncheck()
  await page.getByLabel('Words', { exact: true }).uncheck()
  check(await page.getByLabel('Grammar', { exact: true }).isChecked(), 'grammar is among the kinds studied')
  await page.goto(URL + '#learn')
  await ready(page)
  let byUse = false, missed = false, byMeaning = false, real = false, written = false, only = true, fits = true, cards = true
  for (let q = 0; q < 60 && !(byUse && missed && byMeaning && real && written); q++) {
    if (q) { await think(page); await goOn(page) }
    only &&= /Grammar/.test(await page.locator('.meta').innerText())
    const sentence = await blankNow(page)
    let pat
    if (sentence !== undefined && !byUse) {
      byUse = true
      check(await page.locator('.prompt').count() === 0, 'a pattern with real sentences is asked by one, and not named')
      check(await page.locator('.blank .gap').count() >= 1 && await page.locator('.blank mark').count() === 0, 'the sentence has a blank where the pattern is')
      const options = page.locator('.step.use .opt:not(.dunno)')
      check(await options.count() === 4 && (await options.first().getAttribute('lang')) === 'ja', 'four patterns are offered for it')
      check(await page.locator('.blank .en').count() === 0, 'its translation is not shown')
      await page.screenshot({ path: path.join(out, `${tag}-1-blank.png`) })
      await page.getByRole('button', { name: 'Show the translation' }).click()
      check(await page.locator('.blank .en').count() === 1, 'until it is asked for')
      fits &&= await fitsNow()
      const fill = fills.get(sentence), at = (await options.locator('span').allInnerTexts()).indexOf(fill)
      check(at >= 0, `the pattern is among them (${fill}: ${sentence})`)
      await options.nth(Math.max(0, at)).click()
      await page.locator('.prompt.pattern').waitFor()
      check(bare(await page.locator('.prompt').innerText()) === named.get(sentence), 'once the blank is filled, the pattern is named')
      check(await page.locator('.blank .gap').count() === 0 && await page.locator('.blank mark').count() >= 1, 'and stands in the sentence, marked')
      check(await page.locator('.step.use .opt.right').count() === 1 && await page.locator('.step.use .opt:visible').count() === 1, 'with the choice that was right')
      check(await page.locator('.step:not(.past) .opt:not(.dunno)').count() === 4, 'then its meaning is asked, among four')
      await page.screenshot({ path: path.join(out, `${tag}-2-meaning.png`) })
      fits &&= await fitsNow()
      pat = await answer(page, true)
      check(await page.locator('.verdict.good').count() === 1, 'both right is right')
      check(await page.locator('.blank').count() === 0, 'and the card takes the place of the question')
    } else if (sentence !== undefined && !missed) {
      missed = true
      await page.locator('.step.use .opt.dunno').click()
      await page.locator('.prompt.pattern').waitFor()
      pat = await answer(page, true)
      check(/the blank was missed/.test(await page.locator('.verdict').innerText()), 'a blank missed with the meaning known is partly right')
      check(await page.locator('.step.use .blank mark').count() >= 1 && await page.locator('.step.use .opt.right').count() === 1, 'and the sentence stays under the card, filled')
      await shot(page, `${tag}-3-missed`)
    } else {
      if (sentence === undefined && !byMeaning) {
        byMeaning = true
        check(await page.locator('.prompt.pattern').count() === 1 && await page.locator('.step .opt:not(.dunno)').count() === 4, 'a pattern without is asked for its meaning, among four')
        pat = await answer(page, false)
        check(await page.locator('.step').count() === 1, 'and for nothing else')
        check(await page.locator('.answer .formed').count() === 1, 'its card says how it is formed')
      } else pat = await answer(page, q % 5 !== 4)
    }
    cards &&= (await page.locator('.answer .form').innerText()) === pat
    await page.locator('.answer .examples li').first().waitFor()
    const from = await page.locator('.answer .examples a.src').evaluateAll(as => as.map(a => a.href))
    if (!real && from.length >= 3 && from.every(h => /tatoeba\.org\/sentences\/show\/\d+$/.test(h))) {
      real = true
      const marks = await page.locator('.answer .examples li').evaluateAll(ls => ls.map(l => l.querySelectorAll('mark').length))
      check(marks.every(n => n > 0), `real sentences of ${pat} mark the pattern`)
      check(await page.locator('.answer h2', { hasText: 'written for the lesson' }).count() === 0, 'and need none written for the lesson')
      const ja = page.locator('.answer .examples .ja').first(), few = await ja.locator('rt').count()
      await ja.click()
      check(await ja.locator('rt').count() >= few, 'a tap shows their furigana')
      await shot(page, `${tag}-4-real`)
    }
    if (!written && from.some(h => /hanabira\.org/.test(h))) {
      written = true
      check(await page.locator('.answer h2', { hasText: 'written for the lesson' }).count() === 1, `sentences written for the lesson of ${pat} are said to be`)
      await shot(page, `${tag}-5-written`)
    }
    fits &&= await fitsNow()
  }
  check(cards, 'after each question the card of what was asked is shown')
  check(byUse && missed, 'patterns were asked by their use')
  check(byMeaning, 'and one by its meaning alone')
  check(real, 'a pattern with real sentences was among the questions')
  check(written, 'and one with sentences written for its lesson')
  check(only, 'with the other kinds switched off, only grammar is asked')
  check(fits, 'grammar questions and cards fit the screen')

  // a bad example flagged, and a pattern hidden
  const list = page.locator('.answer .examples li'), n = await list.count()
  await page.locator('.answer .examples .flag').first().click()
  check(await list.count() === n - 1 && /will not be shown again/.test(await page.locator('.answer .flagged').innerText()), 'a sentence flagged as a bad example is gone')
  await page.getByRole('button', { name: 'Undo' }).click()
  check(await list.count() === n, 'and back when that is undone')
  await page.locator('.answer .examples .flag').first().click()
  const hidden = await page.locator('.answer .form').innerText()
  await page.getByRole('button', { name: 'Never ask this grammar pattern' }).click()
  check(/Hidden/.test(await page.locator('.answer .manage').innerText()) && await page.getByRole('button', { name: 'Ask it again' }).count() === 1, 'a pattern can be hidden, and shown again')
  await shot(page, `${tag}-6-hidden`)
  let again = false
  for (let q = 0; q < 12; q++) { await think(page, 120); await goOn(page); again ||= (await answer(page, true)) === hidden }
  check(!again, `hidden, ${hidden} is not asked again`)
  await page.goto(URL + '#settings')
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  check(/1 item is hidden and never asked; 1 example sentence is flagged and not shown/.test(await page.locator('.settings').innerText()), 'settings say what is hidden')
  fits &&= await fitsNow()
  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: /Show them all again/ }).click()
  await page.getByRole('button', { name: /Show them all again/ }).waitFor({ state: 'detached' })
  check(!/hidden and never asked/.test(await page.locator('.settings').innerText()), 'and can show it all again')
}

/** The other tabs: everything can be looked through and found, marked as known or not, and noted on; the day's
 * work is counted and drawn; and the sources are named. */
/** A pattern that its sentences have in other forms than its title: asked as the sentence has it, among others in
 * that form. It is starred, so that it can be asked for. */
async function fitted(page, tag) {
  await page.goto(URL + '#browse/g/0/all/' + encodeURIComponent(bare(inflected)))
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  await page.locator('.list li', { has: page.locator('.what b', { hasText: new RegExp(`^${inflected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().locator('button').click()
  await page.locator('.sheet').getByRole('button', { name: 'Star' }).click()
  await page.keyboard.press('Escape')
  await stored(page, 'stars')
  await page.goto(URL + '#learn/starred')
  await ready(page)
  const sentence = await blankNow(page), fill = fills.get(sentence)
  const options = await page.locator('.step.use .opt:not(.dunno) span').allInnerTexts()
  check(sentence !== undefined && fill !== undefined && !bare(inflected).split(' / ').includes(fill), `${inflected} is asked where a sentence has it in a form of its own (${fill}: ${sentence})`)
  check(options.length === 4 && new Set(options).size === 4 && options.includes(fill), `and that form is among the choices, each in a form to fit (${options.join(' ')})`)
  check(options.filter(o => o.at(-1) === fill?.at(-1)).length >= 3, 'most of them ending as it does')
  await shot(page, `${tag}-6-fitted`)
  await page.locator('.step.use .opt:not(.dunno)').nth(Math.max(0, options.indexOf(fill))).click()
  await page.locator('.prompt.pattern').waitFor()
  check((await page.locator('.blank mark').allInnerTexts()).join('～') === fill, 'filled in, the sentence has it whole, marked')
}

async function pages(page, tag) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  for (let q = 0; q < 7; q++) { await answer(page, q % 3 !== 0); await think(page); await goOn(page) }

  await page.goto(URL + '#browse')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  check(await page.locator('.list li').count() === 60 && /7,832 words/.test(await page.locator('.tally').innerText()), 'browse lists the words, a screenful at a time')
  await page.getByRole('button', { name: /Show more/ }).click()
  check(await page.locator('.list li').count() === 180, 'and more when asked')
  check(await page.getByRole('button', { name: /^I (don't )?know these/ }).count() === 0, 'the whole of a kind is not marked at once')
  const cut = await page.evaluate(() => [...document.querySelectorAll('.list .gloss')].filter(g => g.clientWidth < 80).length)
  check(cut === 0, 'every row has room for its meaning')
  await shot(page, `${tag}-1-browse`)
  await page.getByLabel('Kind').selectOption({ label: 'Kanji' })
  await page.getByLabel('Level').selectOption({ label: 'N5' })
  const tally = await page.locator('.tally').innerText()
  check(/^\d+ kanji: /.test(tally) && /taken as known/.test(tally), `a kind and a level narrow the list, and say how its items stand (${tally})`)
  check(await page.getByRole('button', { name: /I don't know these/ }).isEnabled(), 'so few can be marked as not known at once')
  await page.getByLabel('Kind').selectOption({ label: 'Words' })
  check(await page.getByRole('button', { name: /I don't know these/ }).isDisabled(), 'the hundreds of words of a level cannot')
  await page.getByLabel('Level').selectOption({ label: 'All levels' })
  const find = page.getByLabel('Search')
  for (const [q, how] of [['gakkou', 'romaji'], ['がっこう', 'kana'], ['学校', 'kanji'], ['school', 'English']]) {
    await find.fill(q)
    check((await page.locator('.list .what b').allInnerTexts()).includes('学校'), `学校 is found by ${how}`)
  }
  await find.fill('gakkou')
  check(await fitsNow(), 'the list fits the screen')
  await page.locator('.list li button', { hasText: '学校' }).first().click()
  const sheet = page.locator('.sheet')
  check((await sheet.locator('.answer .form').innerText()) === '学校', 'an item opens as its card')
  check(/Taken as known/.test(await sheet.locator('.standing').innerText()), 'which says how it stands: far below the level, taken as known')
  await sheet.getByRole('button', { name: "I don't know this" }).click()
  check(/Learning/.test(await sheet.locator('.standing').innerText()), 'and it can be marked as not known')
  await sheet.getByRole('button', { name: 'Add a note' }).click()
  await sheet.getByLabel('Your note').fill('がっ + こう')
  await shot(page, `${tag}-2-card`)
  await page.keyboard.press('Escape')
  check(await sheet.count() === 0, 'Escape closes the card, from the note being written too')
  check(/learning/.test(await page.locator('.tally').innerText()), 'the list shows it')
  await stored(page, 'notes')   // read after the note being written, so the page is not left before that is in
  await page.reload()
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  check((await find.inputValue()) === 'gakkou', 'the list is as it was after a reload')
  await page.locator('.list li button', { hasText: '学校' }).first().click()
  check((await sheet.getByLabel('Your note').inputValue()) === 'がっ + こう', 'a note written on a card is kept')
  await sheet.getByRole('button', { name: 'I know this' }).click()
  check(/Known/.test(await sheet.locator('.standing').innerText()), 'and it can be marked as known')
  await page.keyboard.press('Escape')
  check(await sheet.count() === 0, 'and closed by Escape after that')
  // several at once
  await page.getByLabel('Kind').selectOption({ label: 'Grammar' })
  await find.fill('because')
  const some = await page.locator('.list li').count()
  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: /^I know these/ }).click()
  await page.getByText(/marked as known/).waitFor()
  await page.getByLabel('Standing').selectOption({ value: 'known' })
  check(some > 3 && await page.locator('.list li').count() === some, `what is listed can be marked as known all at once (${some} patterns)`)

  await page.goto(URL + '#stats')
  await page.getByRole('heading', { name: 'Stats' }).waitFor()
  const tiles = await page.locator('.tile').allInnerTexts()
  check(/Questions today\s+7\b/.test(tiles[0]) && /Days in a row\s+1\b/.test(tiles[1]) && /%/.test(tiles[2]), `the day is counted: ${tiles.map(t => t.replace(/\s+/g, ' ')).join(' | ')}`)
  check(await page.locator('.activity .col').count() === 30 && await page.locator('.activity .col .bar').count() === 1, 'and drawn among the last thirty')
  await page.locator('.activity .col').last().hover()
  check(/7 questions/.test(await page.locator('.told').innerText()) && /Today/.test(await page.locator('.told').innerText()), 'a day says its figures when pointed at')
  await page.locator('.activity summary').click()
  check(await page.locator('.activity tbody tr').count() === 1, 'and all are there as a table')
  check(await page.locator('table.stand').count() === 3 && await page.locator('table.stand tbody tr').count() === 15, 'every kind and level says how its items stand')
  const row = await page.locator('table.stand').nth(1).locator('tfoot td').allInnerTexts()
  check(row.slice(1).reduce((a, x) => a + +x.replace(/,/g, ''), 0) === 7832, `and the words add up (${row.slice(1).join(' + ')})`)
  await shot(page, `${tag}-3-stats`)
  const inside = await page.evaluate(() => [...document.querySelectorAll('table.stand, .activity, .tiles')].every(el => {
    const card = el.closest('section'), edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight)
    return el.getBoundingClientRect().right <= edge + 1 && el.scrollWidth <= el.clientWidth + 1
  }))
  check(await fitsNow() && inside, 'the figures fit the screen, and their card')

  await page.goto(URL + '#about')
  await page.getByRole('heading', { name: 'About' }).waitFor()
  check(await page.locator('.sources li').count() === 9 && await page.locator('.sources a[href*="tatoeba.org"]').count() === 1 && await page.locator('.sources a[href*="hanabira.org"]').count() === 1, 'the sources are named, each with its licence')
  await page.getByText(/works offline/).waitFor({ timeout: 20_000 }).catch(() => {})
  check(await page.getByText(/works offline/).count() === 1, 'and the app says that it is kept for offline use')
  await shot(page, `${tag}-4-about`)
  check(await fitsNow(), 'the page fits the screen')
}

/** Once it has been opened, the app needs no network: it starts, asks, and shows cards with their sentences. */
async function offline(page, context) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  // everything is fetched in the background after the first start
  await page.waitForFunction(async () => {
    let n = 0
    for (const name of await caches.keys()) n += (await (await caches.open(name)).keys()).length
    return n >= 70
  }, null, { timeout: 60_000 })
  await context.setOffline(true)
  await page.reload()
  await ready(page)
  check(true, 'with no network, the app starts')
  let cards = 0, sentences = 0
  for (let q = 0; q < 12; q++) {
    await answer(page, true)
    cards += await page.locator('.answer .form').count()
    await page.locator('.answer .examples li, .answer .strokes .ink path').first().waitFor({ timeout: 3000 }).catch(() => {})
    sentences += await page.locator('.answer .examples li').count() ? 1 : 0
    await think(page)
    await goOn(page)
  }
  check(cards === 12, 'asks its questions and shows their cards')
  check(sentences > 3, `with their sentences (${sentences} of 12 cards had some)`)
  await page.goto(URL + '#browse')
  await page.getByLabel('Search').fill('taberu')
  await page.locator('.list li button', { hasText: '食べる' }).first().click()
  await page.locator('.sheet .answer .examples li').first().waitFor()
  check(true, 'and any card can be looked up')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  await page.goto(URL + '#learn')
  await ready(page)
  check(/12 today/.test(await page.locator('.bar').innerText()), 'progress made offline is kept')
  await context.setOffline(false)
}

/** A check of what is taken as known: from the list of a level, a run through a sample of it, and what it found. */
async function checking(page, tag) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  await page.goto(URL + '#browse/w/4')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  const offer = page.locator('.check'), taken = +(/^([\d,]+) of N4 are taken as known/.exec(await offer.innerText())?.[1].replace(/,/g, '') ?? 0)
  check(taken > 500, `the list of a level says how much of it is taken as known without having been asked (${taken})`)
  await offer.getByRole('link', { name: 'Check 20 of them' }).click()
  await ready(page)
  check(/Checking N4 words: 1 of 20/.test(await page.locator('footer.bar').innerText()) && /N4\s+Word\s+check/i.test(await page.locator('.meta').innerText()), 'a check asks twenty of them')
  await shot(page, `${tag}-1-question`)
  const asked = [], missed = []
  for (let q = 0; q < 20; q++) {
    const form = await answer(page, q % 5 !== 2)
    asked.push(form)
    if (q % 5 === 2) missed.push(form)
    await think(page)
    await page.locator('.after .go').click()
    if (q < 19) await ready(page)
  }
  check(new Set(asked).size === 20 && asked.every(f => index.w.f.some((w, row) => w === f && index.w.l[row] === '4')), 'each an N4 word, none twice')
  await page.getByRole('heading', { name: '16 of 20 right' }).waitFor()
  const said = await page.locator('.checked').innerText()
  check(/The 4 missed are being learned now/.test(said), 'at its end it says how many were right, and that what was missed is being learned')
  check(/takes less as known.*your level in words is now put at about [\d,]+ of 7,832, from [\d,]+/.test(said.replace(/\s+/g, ' ')), 'and that less is taken as known for it')
  check(JSON.stringify(await page.locator('.checked .rows .what').allInnerTexts()) === JSON.stringify(missed), `with what was missed listed (${missed.join(' ')})`)
  await shot(page, `${tag}-2-result`)
  check(await fitsNow(), 'the result fits the screen')
  await page.locator('.checked .rows button').first().click()
  check((await page.locator('.sheet .answer .form').innerText()) === missed[0], 'each of them opens as its card')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Check 20 more' }).click()
  await ready(page)
  check(/1 of 20/.test(await page.locator('footer.bar').innerText()) && !asked.includes(await question(page)), 'another twenty can be checked, of what has not been asked')
  await page.getByRole('link', { name: 'Stop' }).click()
  await page.locator('footer.bar', { hasText: 'today' }).waitFor()
  check(await page.locator('.meta', { hasText: 'check' }).count() === 0, 'a check can be stopped, back to the questions of the day')
  // what was missed comes back there, in minutes
  await page.goto(URL + '#browse/w/4/learning')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  check(await page.locator('.list li').count() === 4, 'the four missed are now being learned')
  await page.goto(URL + '#stats')
  await page.getByRole('heading', { name: 'Stats' }).waitFor()
  check(/Questions today\s+20\b/.test((await page.locator('.tile').allInnerTexts())[0]), 'and the questions of a check count for the day')
}

/** A pattern of written Japanese has sentences from Wikipedia, each with a link to its article. */
async function prose(page, tag) {
  await page.goto(URL + '#browse/g/1/all/' + encodeURIComponent('をよそに'))
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  await page.locator('.list li button').first().click()
  const from = page.locator('.sheet .examples a.src', { hasText: 'Wikipedia' })
  await from.first().waitFor()
  const href = await from.first().getAttribute('href'), title = await from.first().getAttribute('title')
  check(/^https:\/\/ja\.wikipedia\.org\/wiki\/%/.test(href) && /translated by NICT/.test(title), `a sentence from Wikipedia links to its article (${decodeURIComponent(href)})`)
  check((await page.locator('.sheet .examples li', { has: page.locator('a.src', { hasText: 'Wikipedia' }) }).first().locator('mark').innerText()) === 'をよそに', 'with the pattern marked in it')
  await shot(page, `${tag}-prose`)
  await page.keyboard.press('Escape')
  await page.goto(URL + '#about')
  await page.getByRole('heading', { name: 'About' }).waitFor()
  check(/translated by the National Institute of Information and Communications Technology \(NICT\) from Japanese sentences on Wikipedia/.test(await page.locator('.about').innerText()), 'and the corpus is credited as NICT asks')
}

/** What the learner stars: from the answer of a question and from a card looked up, then all of it as one list,
 * and gone through as questions. keys: by the keyboard where there is one. */
async function starring(page, tag, keys) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  const star = page.locator('.answer .head button.star').last(), on = () => star.getAttribute('aria-pressed')
  // after an answer: by its button, or by S
  const first = await answer(page, true)
  check(await on() === 'false', 'an answer has a star to give')
  if (keys) await page.keyboard.press('s'); else await star.click()
  check(await on() === 'true' && (await star.innerText()) === '★', `the item asked is starred${keys ? ' by S' : ''}`)
  if (keys) { await page.keyboard.press('s'); check(await on() === 'false', 'and S takes the star off again'); await page.keyboard.press('s') }
  await shot(page, `${tag}-1-answer`)
  await think(page)
  await page.locator('.after .go').click()
  await ready(page)
  // from a card looked up: a pattern above the level, never asked, and a word far below it
  const sheet = page.locator('.sheet')
  await page.goto(URL + '#browse/g/1/new')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  const pattern = await page.locator('.list .what b').first().innerText()
  await page.locator('.list li button').first().click()
  await sheet.getByRole('button', { name: 'Star' }).click()
  await page.keyboard.press('Escape')
  check(await page.locator('.list li').first().locator('.star.on').count() === 1, 'a card looked up is starred, and its row says so')
  await page.getByLabel('Kind').selectOption({ label: 'Words' })
  await page.getByLabel('Level').selectOption({ label: 'All levels' })
  await page.getByLabel('Standing').selectOption({ index: 0 })
  await page.getByLabel('Search').fill('gakkou')
  await page.locator('.list li button', { hasText: '学校' }).first().click()
  await sheet.getByRole('button', { name: 'Star' }).click()
  await page.keyboard.press('Escape')
  // all of it, from wherever the list was: the last starred first, of every kind
  const all = page.getByRole('button', { name: /★ Starred/ })
  check(/\(3\)/.test(await all.innerText()), 'the list says how much is starred')
  await all.click()
  const listed = () => page.locator('.list .what b').allInnerTexts()
  check(JSON.stringify(await listed()) === JSON.stringify(['学校', pattern, first]), `what is starred is one list, the last starred first (${(await listed()).join(' ')})`)
  check(/#browse\/a\/0\/starred/.test(page.url()) && (await page.getByLabel('Search').inputValue()) === '' && await page.locator('.list .kind').count() === 3, 'of every kind, each row saying which')
  check(/3 items/.test(await page.locator('.tally').innerText()), 'and counted')
  await shot(page, `${tag}-2-list`)
  check(await fitsNow(), 'the list fits the screen')
  await page.getByLabel('Kind').selectOption({ label: 'Grammar' })
  check(JSON.stringify(await listed()) === JSON.stringify([pattern, first].filter(f => index.g.pat.includes(f))), 'a kind narrows it')
  await page.getByLabel('Kind').selectOption({ label: 'All kinds' })
  await stored(page, 'stars')
  await page.reload()
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  check((await listed()).length === 3, 'the stars outlast a reload')
  // as questions: each once, whatever its kind and whether it was ever asked
  await page.getByRole('link', { name: 'Go through them as questions' }).click()
  await ready(page)
  check(/Starred: 1 of 3/.test(await page.locator('footer.bar').innerText()) && /starred/.test(await page.locator('.meta').innerText()), 'what is starred can be gone through as questions')
  const asked = []
  for (let q = 0; q < 3; q++) {
    asked.push(await answer(page, q !== 0))
    if (q === 0) check(await on() === 'true', 'each says that it is starred')
    await think(page)
    await page.locator('.after .go').click()
    if (q < 2) await ready(page)
  }
  check(JSON.stringify([...asked].sort()) === JSON.stringify(['学校', pattern, first].sort()), `each of them once (${asked.join(' ')})`)
  await page.getByRole('heading', { name: '2 of 3 right' }).waitFor()
  const said = await page.locator('.checked').innerText()
  check(/The one missed will be asked again in a few minutes/.test(said) && JSON.stringify(await page.locator('.checked .rows .what').allInnerTexts()) === JSON.stringify([asked[0]]), 'at the end it says how it went, and what was missed')
  await shot(page, `${tag}-3-result`)
  check(await fitsNow(), 'the result fits the screen')
  await page.getByRole('button', { name: 'Go through them again' }).click()
  await ready(page)
  check(/Starred: 1 of 3/.test(await page.locator('footer.bar').innerText()), 'and they can be gone through again')
  await page.getByRole('link', { name: 'Stop' }).click()
  await page.locator('footer.bar', { hasText: 'today' }).waitFor()
  // the star off: one from its card, the rest at once
  await page.goto(URL + '#browse/a/0/starred')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  await page.locator('.list li button', { hasText: '学校' }).first().click()
  await sheet.getByRole('button', { name: 'Star' }).click()
  await page.keyboard.press('Escape')
  check(JSON.stringify(await listed()) === JSON.stringify([pattern, first]), 'a star taken off on the card takes the item off the list')
  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Take the star off these 2' }).click()
  await page.getByText(/Nothing is starred yet/).waitFor()
  check(await page.locator('.list li').count() === 0 && !/\(/.test(await all.innerText()), 'and the stars of all that is listed can be taken off at once')
  await all.click()
  check(await page.locator('.list li').count() === 60 && /#browse\/a\/0\/all/.test(page.url()), 'from there, back to everything')
}

/** "a few minutes", "2 hours", "7 months", as said under a grade: in days. */
const inDays = when => { const [, n, unit] = /^(\d+) (minute|hour|day|month|year)s?$/.exec(when) ?? [0, 0, 'minute']; return +n * { minute: 1 / 1440, hour: 1 / 24, day: 1, month: 30.4, year: 365 }[unit] }
/** The names the item of the answer on screen, asked as `form`, can have: a pattern's, or a kanji's and words'. */
async function namesOf(page, form) {
  const pattern = await page.locator('.answer .form').first().evaluate(el => el.classList.contains('pattern'))
  return pattern ? ['g:' + index.g.id[index.g.pat.indexOf(form)]] : ['k:' + form, ...rowsOf(form).map(row => 'w:' + index.w.id[row])]
}
const cardOf = async (page, names) => { const all = await cardsNow(page); return names.map(n => all[n]).find(Boolean) }
const memories = c => [c.m.s, ...(c.r ? [c.r.s] : [])]

/** A right answer graded once its card is seen: three buttons, hard, medium and easy, each saying when the item
 * would come back. Hard: a guess, learned again and asked within minutes, and not counted as right. Medium: known
 * only from the choices, asked again within the day where easy would wait months. keys: by H and M. */
async function grading(page, tag, keys) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  const hard = await answer(page, true)
  const names = await page.locator('.grades .name').allInnerTexts(), whens = await page.locator('.grades .when').allInnerTexts()
  check(names.length === 3 && /^Hard/.test(names[0]) && /^Medium/.test(names[1]) && /^Easy/.test(names[2]), `a right answer is graded hard, medium or easy (${names.join(' / ').replace(/\n/g, ' ')})`)
  check(whens[0] === 'a few minutes' && inDays(whens[1]) > 0 && inDays(whens[1]) < inDays(whens[2]), `each says when the item would come back (${whens.join(' / ')})`)
  check(/Right\. How well did you know it\?/.test(await page.locator('.verdict').innerText()), 'and the answer asks for it')
  check(await page.locator('.grades .go').evaluate(el => el === document.activeElement), 'easy has the focus, as Next had')
  await shot(page, `${tag}-1-graded`)
  check(await fitsNow(), 'the grades fit the screen')
  const hardNames = await namesOf(page, hard)
  if (keys) await page.keyboard.press('h'); else await page.getByRole('button', { name: /^Hard/ }).click()
  await ready(page)
  const guessed = await cardOf(page, hardNames)
  check(guessed && memories(guessed).every(s => s < 1 / 24) && guessed.l === 1, `graded hard${keys ? ' by H' : ''}, it is learned again, as if missed`)

  // medium, on the next right answer to an item never asked before
  let medium = await answer(page, true)
  for (let q = 0; q < 5 && (medium === hard || await page.locator('.meta', { hasText: 'review' }).count()); q++) { await goOn(page); medium = await answer(page, true) }
  const [, mediumWhen, easyWhen] = await page.locator('.grades .when').allInnerTexts(), mediumNames = await namesOf(page, medium)
  if (keys) await page.keyboard.press('m'); else await page.getByRole('button', { name: /^Medium/ }).click()
  await ready(page)
  const known = await cardOf(page, mediumNames)
  check(known && memories(known).every(s => s >= 0.5 && s <= 2) && inDays(mediumWhen) < inDays(easyWhen), `graded medium${keys ? ' by M' : ''}, it has a day's memory: back in ${mediumWhen}, where easy said ${easyWhen}`)

  // the guess comes back within minutes
  let back = false
  for (let q = 0; q < 15 && !back; q++) {
    back = (await answer(page, true)) === hard
    await think(page, 40)
    await goOn(page)
  }
  check(back, 'what was guessed comes back within the sitting')
  const days = Object.values(await stored(page, 'days') ?? {}), n = days.reduce((a, d) => a + d.n, 0), ok = days.reduce((a, d) => a + d.ok, 0)
  check(n > 2 && ok === n - 1, `and the day counts it as not right (${ok} of ${n})`)
}

/** The flashcard pile: cards put in from an answer and from Browse, a batch of suggestions checked and put in, and a
 * pass through the pile, with a card seen again soon, one taken out and put back, and others taken out and kept.
 * Learn is left as it was. keys: by the keyboard where there is one; else by taps. */
async function flashcards(page, tag, keys) {
  const fitsNow = async () => !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  // from the answer of a question: by its button, or by F
  const first = await answer(page, true)
  const toggle = page.locator('.answer .head button.pile'), on = () => toggle.getAttribute('aria-pressed')
  check(await on() === 'false', 'an answer can be put in the flashcards')
  if (keys) await page.keyboard.press('f'); else await toggle.click()
  check(await on() === 'true', `${first} is put in the flashcards${keys ? ' by F' : ''}`)
  await shot(page, `${tag}-0-answer`)
  check(await fitsNow(), 'the answer, with its button, fits the screen')
  await think(page)
  await goOn(page)
  const learn = async () => JSON.stringify([await stored(page, 'days'), await stored(page, 'meta'), await cardsNow(page)])
  const before = await learn()
  // from a card looked up in Browse
  await page.goto(URL + '#browse/w/0/all/gakkou')
  await page.getByRole('heading', { name: 'Browse' }).waitFor()
  await page.locator('.list li button', { hasText: '学校' }).first().click()
  await page.locator('.sheet .answer .head button.pile').click()
  check(await page.locator('.sheet .answer .head button.pile').getAttribute('aria-pressed') === 'true', 'and a card looked up in Browse')
  await page.keyboard.press('Escape')

  await page.goto(URL + '#flashcards')
  await page.getByRole('heading', { name: 'Flashcards' }).waitFor()
  const piled = () => page.locator('.pilelist .what b').allInnerTexts()
  // a row as the item it is: 的 the kanji, 的 read てき and 的 read まと are three
  const named = rows => rows.evaluateAll(lis => lis.map(li => li.dataset.item))
  check(/^2 cards in your pile/.test(await page.locator('.flash > p').first().innerText()) && JSON.stringify(await piled()) === JSON.stringify(['学校', first]), `the pile has both, the last put in first (${(await piled()).join(' ')})`)
  const mine = await named(page.locator('.pilelist li'))
  check(await fitsNow(), 'the pile fits the screen')

  // a batch of suggestions: three near the level left out as too easy, the rest put in
  await page.getByRole('link', { name: 'Suggest cards' }).click()
  await page.getByRole('heading', { name: 'Suggested cards' }).waitFor()
  const rows = page.locator('.proposals li'), offered = await named(rows)
  const counts = () => Promise.all(['Kanji', 'Words', 'Grammar'].map(k => page.getByLabel(k, { exact: true }).inputValue()))
  check(JSON.stringify(await counts()) === '["5","10","5"]', 'to start with, 5 kanji, 10 words and 5 grammar patterns are asked for')
  check(offered.length === 20 && !offered.some(x => mine.includes(x)), 'twenty are suggested, none of them in the pile')
  // grouped by kind, each row of its kind
  const groups = (await page.locator('.suggest h2').allInnerTexts()).map(h => h.toLowerCase())
  const ofKind = async (k, key) => (await named(page.locator('.suggest .kind', { has: page.locator('h2', { hasText: k }) }).locator('li'))).every(x => x.startsWith(key + ':'))
  check(JSON.stringify(groups) === JSON.stringify(['kanji · 5', 'words · 10', 'grammar · 5']) && await ofKind('Kanji', 'k') && await ofKind('Words', 'w') && await ofKind('Grammar', 'g'), `grouped by kind (${groups.join(', ')})`)
  check(await rows.first().locator('.gloss').innerText() === '', 'each shows the item alone')
  await rows.first().locator('button').click()
  check((await rows.first().locator('.gloss').innerText()).length > 0, 'and its meaning at a tap')
  const near = page.locator('.proposals li', { hasText: 'near your level' })
  const easy = []
  for (let j = 0; j < 3; j++) { easy.push(...await named(near.nth(j))); await near.nth(j).locator('input').uncheck() }
  check(/17 of 20 checked/.test(await page.locator('.after').innerText()), 'what is too easy is unchecked')
  await shot(page, `${tag}-1-suggest`)
  check(await fitsNow(), 'the suggestions fit the screen')
  await page.getByRole('button', { name: 'Put 17 cards in the pile' }).click()
  await page.getByRole('heading', { name: 'Flashcards' }).waitFor()
  check(/17 cards put in your pile\. The 3 left out will not be suggested again for 3 months/.test(await page.locator('.verdict').innerText()), 'the rest are put in the pile')
  const all = await named(page.locator('.pilelist li'))
  check(all.length === 19 && easy.every(x => !all.includes(x)), `nineteen in all, not those left out (${all.length}; ${easy.filter(x => all.includes(x)).join(' ')})`)
  await page.getByRole('link', { name: 'Suggest cards' }).click()
  await page.getByRole('heading', { name: 'Suggested cards' }).waitFor()
  // kanji alone: 8 of them, and no words or grammar
  await page.getByLabel('Words', { exact: true }).fill('0')
  await page.getByLabel('Grammar', { exact: true }).fill('0')
  await page.getByLabel('Kanji', { exact: true }).fill('8')
  await page.locator('.suggest h2', { hasText: '8' }).waitFor()
  const again = await named(page.locator('.proposals li'))
  check(again.length === 8 && again.every(x => x.startsWith('k:')) && await page.locator('.suggest h2').count() === 1, `as many of each kind as asked for: 8 kanji alone (${again.length})`)
  check(!again.some(x => easy.includes(x) || all.includes(x)), `none of the pile, nor what was left out (${again.filter(x => easy.includes(x) || all.includes(x)).join(' ')})`)
  await shot(page, `${tag}-1-kanji`)
  check(await fitsNow(), 'the counts fit the screen')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.getByRole('heading', { name: 'Flashcards' }).waitFor()

  // a pass through the pile
  await page.getByRole('link', { name: 'Start' }).click()
  await page.locator('.front').waitFor()
  check(await page.locator('.answer').count() === 0, 'a card shows the item alone')
  await shot(page, `${tag}-2-front`)
  check(await fitsNow(), 'and fits the screen')
  const act = async how => {
    if (keys) await page.keyboard.press({ soon: 'a', out: 'r', keep: 'Enter' }[how])
    else await page.getByRole('button', { name: { soon: /^Again soon/, out: /^Remove/, keep: /^Keep/ }[how] }).click()
    await page.locator('.front, h1:has-text("Through the pile")').first().waitFor()
  }
  const turn = async () => {
    if (keys) await page.keyboard.press('Enter'); else await page.locator('.front').click()
    await page.locator('.answer').waitFor()
  }
  let soon, back = -1, out = 0, undone = false, passed = false
  for (let n = 0; n < 40; n++) {
    if (await page.getByRole('heading', { name: 'Through the pile' }).count()) { passed = true; break }
    const form = await page.locator('.front .prompt').innerText()
    await turn()
    if (n === 0) {
      check((await page.locator('.answer .form').innerText()) === form && await page.locator('.answer .head button.pile').count() === 0, `turned over, it is ${form} in full`)
      await shot(page, `${tag}-3-back`)
      check(await fitsNow(), 'which fits the screen')
      soon = form
      await act('soon')
    } else if (form === soon && back < 0) { back = n; await act('keep') }
    else if (out < 2) {
      await act('out')
      if (!undone) {
        check(/Took .* out of the pile/.test(await page.locator('.nudge').innerText()), `${form} is taken out`)
        if (keys) await page.keyboard.press('u'); else await page.getByRole('button', { name: 'Put it back' }).click()
        check((await page.locator('.front .prompt').innerText()) === form, `and put back${keys ? ' by U' : ''}`)
        undone = true
        await turn()
        await act('out')
      }
      out++
    } else await act('keep')
  }
  check(back === 6, `a card to be seen again soon comes back after five others (${back})`)
  check(passed && /17 kept, 2 taken out; 1 seen again soon/.test(await page.locator('.flash').innerText()), `at the end of the pass it says how it went: ${(await page.locator('.flash p').first().innerText().catch(() => ''))}`)
  await shot(page, `${tag}-4-done`)
  await page.getByRole('link', { name: 'Back to the pile' }).click()
  await page.getByRole('heading', { name: 'Flashcards' }).waitFor()
  check((await piled()).length === 17, 'the pile has what was kept')
  await shot(page, `${tag}-5-pile`)
  await page.getByRole('link', { name: 'Suggest cards' }).click()
  await page.getByRole('heading', { name: 'Suggested cards' }).waitFor()
  check(JSON.stringify(await counts()) === '["8","0","0"]', 'the counts last set are kept')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.getByRole('heading', { name: 'Flashcards' }).waitFor()
  check(await learn() === before, 'and Learn is as it was: no question counted, no card moved')
}

async function firstRun(page, tag) {
  await page.clock.install({ time: new Date() })
  await page.goto(URL)
  await page.getByRole('heading', { name: 'Where are you now?' }).waitFor()
  await shot(page, `${tag}-1-setup`)
  await page.getByRole('button', { name: /Around N2/ }).click()
  await ready(page)
  await shot(page, `${tag}-2-question`)
}

try {
  await up()

  await run('desktop', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'desktop')
    // by keyboard: don't know, twice if it is asked two things. What is asked by a blank is named only after it
    const blank = await blankNow(page) !== undefined
    if (blank) await page.keyboard.press('0')
    const shownAs = await page.locator('.prompt').innerText()
    await page.keyboard.press('0')
    if (!blank && await page.locator('.after').count() === 0) await page.keyboard.press('0')
    await page.locator('.after').waitFor()
    check(await page.locator('.verdict.bad').count() === 1, 'a "don\'t know" is counted as not known')
    const first = await page.locator('.answer .form').innerText()
    check(first === shownAs, 'the card of what was asked is shown')
    await shot(page, 'desktop-3-answer')
    await page.keyboard.press('Enter')
    await ready(page)

    const asked = [first]
    let back = false, looked = false
    for (let q = 0; q < 30; q++) {
      const form = await answer(page, true)
      if (form === first) back = true
      asked.push(form)
      if (q === 3) await shot(page, 'desktop-4-right')
      looked ||= await lookUp(page, 'desktop-6')
      await think(page)
      await goOn(page)
    }
    check(looked, 'a word with sentences and kanji was among the questions')
    check(back, 'what was missed comes back within the sitting')
    check(new Set(asked).size > 10, `different items are asked (${new Set(asked).size} of ${asked.length})`)
    const bar = await page.locator('.bar').innerText()
    const [, today, fresh] = /(\d+) today, (\d+) new/.exec(bar) ?? []
    check(+today === 31 && +fresh < 31, `the day's count is kept, reviews among it: ${bar.replace(/\n/g, ' ')}`)

    const before = await question(page)
    await page.reload()
    await ready(page)
    check(/31 today/.test(await page.locator('.bar').innerText()), 'progress outlasts a reload')
    check((await question(page)) === before, 'the same question is asked after a reload')

    // settings, and a backup out and in again
    await page.goto(URL + '#settings')
    await page.getByRole('heading', { name: 'Settings' }).waitFor()
    await shot(page, 'desktop-5-settings')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export a backup' }).click()])
    const file = path.join(out, 'backup.json')
    await download.saveAs(file)
    await page.getByText('Backup saved.').waitFor()
    page.once('dialog', d => d.accept())
    await page.getByRole('button', { name: /Erase all progress/ }).click()
    await page.getByRole('heading', { name: 'Where are you now?' }).waitFor()
    check(true, 'erasing starts over')
    await page.getByRole('button', { name: /Around N5/ }).click()
    await page.goto(URL + '#settings')
    await page.locator('input[type=file]').setInputFiles(file)
    await page.getByText(/This backup of/).waitFor()
    // the page starts again from what was imported
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: /Replace this device/ }).click()])
    await page.getByRole('heading', { name: 'Settings' }).waitFor()
    await page.goto(URL + '#learn')
    await ready(page)
    check(/31 today/.test(await page.locator('.bar').innerText()), 'a backup restores the progress')
    check((await question(page)) === before, 'and the same question is next')

    await typed(page, 'desktop-7')
    // typing switched off: the same words are asked by choice
    await page.goto(URL + '#settings')
    await page.getByLabel('Type the answers of words I know').uncheck()
    await page.goto(URL + '#learn')
    await ready(page)
    let any = false
    for (let q = 0; q < 8; q++) { any ||= await typedNow(page); await answer(page, true); await think(page); await goOn(page) }
    check(!any, 'with typing switched off, nothing is typed')
  })

  await run('pages', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'pages')
    await pages(page, 'pages')
  })

  await run('pages-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'pages-phone')
    await pages(page, 'pages-phone')
  })

  await run('offline', { width: 390, height: 844 }, async (page, context) => {
    await firstRun(page, 'offline')
    await offline(page, context)
  })

  await run('check', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'check')
    await checking(page, 'check')
    await prose(page, 'check')
  })

  await run('check-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'check-phone')
    await checking(page, 'check-phone')
  })

  await run('starred', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'starred')
    await starring(page, 'starred', true)
  })

  await run('starred-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'starred-phone')
    await starring(page, 'starred-phone', false)
  })

  await run('grading', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'grading')
    await grading(page, 'grading', true)
  })

  await run('grading-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'grading-phone')
    await grading(page, 'grading-phone', false)
  })

  await run('flashcards', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'flashcards')
    await flashcards(page, 'flashcards', true)
  })

  await run('flashcards-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'flashcards-phone')
    await flashcards(page, 'flashcards-phone', false)
  })

  await run('grammar', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'grammar')
    await grammar(page, 'grammar')
    await fitted(page, 'grammar')
  })

  await run('grammar-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'grammar-phone')
    await grammar(page, 'grammar-phone')
    await fitted(page, 'grammar-phone')
  })

  await run('phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'phone')
    await answer(page, false)
    await shot(page, 'phone-3-answer')
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    check(!wide, 'nothing is wider than the screen')
    let looked = await lookUp(page, 'phone-6')
    for (let q = 0; q < 12 && !looked; q++) {
      await goOn(page)
      await answer(page, true)
      looked = await lookUp(page, 'phone-6')
    }
    check(looked, 'a word with sentences and kanji was among the questions')
    await goOn(page)
    for (let q = 0; q < 10; q++) { await answer(page, true); await think(page); await goOn(page) }
    await monthOn(page)
    check(await untilTyped(page), 'a month later, a word that was known is asked by typing')
    await shot(page, 'phone-7-typed')
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'the typed question fits the screen')
    await answer(page, true, { meaning: 'xyzzy' })
    await page.locator('.after').waitFor()
    await shot(page, 'phone-7-typed-missed')
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'and its answer')
    await page.goto(URL + '#settings')
    await page.getByRole('heading', { name: 'Settings' }).waitFor()
    await shot(page, 'phone-5-settings')
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'settings fit the screen')
  })
} finally {
  over = true
  server.kill()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
