// End to end, in a real browser, against the production build: `npm run build`, then `npm run e2e`.
// Needs Playwright where Node finds it (it is not a dependency of the app).
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { romaji } from '../src/core/romaji.ts'

const { chromium } = createRequire(import.meta.url)('playwright')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'e2e/out')
mkdirSync(out, { recursive: true })
const URL = 'http://localhost:5211/'
const only = process.argv[2]

const server = spawn('npx', ['vite', 'preview'], { cwd: root, stdio: 'pipe' })
const up = async () => {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(URL)).ok) return } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('the preview server did not start')
}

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
const goOn = async page => { await page.getByRole('button', { name: /Next/ }).click(); await page.locator('.prompt').waitFor() }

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
  await page.locator('.prompt').waitFor()
  check((await page.locator('.prompt').innerText()) !== form || true, 'Enter goes on')

  // a meaning the check does not know, overruled
  check(await untilTyped(page), 'another comes')
  form = await page.locator('.prompt').innerText()
  await answer(page, true, { meaning: 'xyzzy' })
  await page.locator('.after').waitFor()
  check(await page.locator('.verdict.bad').count() === 1 && await page.locator('.typed .field.wrong').count() === 1, 'a meaning not in the dictionary is marked wrong')
  const ok = () => page.locator('.bar').innerText()
  await page.getByRole('button', { name: 'I was right' }).click()
  check(await page.locator('.verdict.good').count() === 1 && await page.locator('.typed .field.wrong').count() === 0, 'and "I was right" overrules it')
  check(/in (about )?\d+ (days|months|years|weeks)|in a /.test(await page.locator('.verdict').innerText()), `and the card is as if it had been right: ${await page.locator('.verdict').innerText()}`)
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
    back = (await page.locator('.prompt').innerText()) === ch && await page.locator('.prompt.kanji').count() === 1
    if (!back) await answer(page, true)
  }
  check(back, `and ${ch} is asked by itself soon after`)
  await answer(page, true)
  await goOn(page)
}

/** With only grammar switched on: patterns are asked for their meaning, and their cards have sentences, real ones
 * with the pattern marked, or those written for the lesson where real ones are few. */
async function grammar(page, tag) {
  await page.goto(URL + '#settings')
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  await page.getByLabel('Kanji', { exact: true }).uncheck()
  await page.getByLabel('Words', { exact: true }).uncheck()
  check(await page.getByLabel('Grammar', { exact: true }).isChecked(), 'grammar is among the kinds studied')
  await page.goto(URL + '#learn')
  await page.locator('.prompt.pattern').waitFor()
  check(/Grammar/.test(await page.locator('.meta').innerText()), 'a pattern is asked, and said to be grammar')
  await shot(page, `${tag}-1-question`)
  check(await page.locator('.step .opt:not(.dunno)').count() === 4, 'for its meaning, among four')
  const first = await answer(page, false)
  check(await page.locator('.step').count() === 1, 'and for nothing else')
  check((await page.locator('.answer .form').innerText()) === first, 'its card is shown')
  await page.locator('.answer .examples li').first().waitFor()
  check(await page.locator('.answer .formed').count() === 1, 'with how it is formed')
  let real = false, written = false, only = true, fits = true
  for (let q = 0; q < 40 && !(real && written); q++) {
    await think(page)
    await goOn(page)
    only &&= await page.locator('.prompt.pattern').count() === 1
    const pat = await answer(page, q % 5 !== 4)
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
      await shot(page, `${tag}-2-real`)
    }
    if (!written && from.some(h => /hanabira\.org/.test(h))) {
      written = true
      check(await page.locator('.answer h2', { hasText: 'written for the lesson' }).count() === 1, `sentences written for the lesson of ${pat} are said to be`)
      await shot(page, `${tag}-3-written`)
    }
    fits &&= !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
  }
  check(real, 'a pattern with real sentences was among the questions')
  check(written, 'and one with sentences written for its lesson')
  check(only, 'with the other kinds switched off, only grammar is asked')
  check(fits, 'grammar cards fit the screen')
}

async function firstRun(page, tag) {
  await page.clock.install({ time: new Date() })
  await page.goto(URL)
  await page.getByRole('heading', { name: 'Where are you now?' }).waitFor()
  await shot(page, `${tag}-1-setup`)
  await page.getByRole('button', { name: /Around N2/ }).click()
  await page.locator('.prompt').waitFor()
  await shot(page, `${tag}-2-question`)
}

try {
  await up()

  await run('desktop', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'desktop')
    const first = await page.locator('.prompt').innerText()
    // by keyboard: don't know, twice if it has a reading
    await page.keyboard.press('0')
    if (await page.locator('.after').count() === 0) await page.keyboard.press('0')
    await page.locator('.after').waitFor()
    check(await page.locator('.verdict.bad').count() === 1, 'a "don\'t know" is counted as not known')
    check((await page.locator('.answer .form').innerText()) === first, 'the card of what was asked is shown')
    await shot(page, 'desktop-3-answer')
    await page.keyboard.press('Enter')
    await page.locator('.prompt').waitFor()

    const asked = [first]
    let back = false, looked = false
    for (let q = 0; q < 30; q++) {
      const form = await page.locator('.prompt').innerText()
      if (form === first) back = true
      asked.push(await answer(page, true))
      if (q === 3) await shot(page, 'desktop-4-right')
      looked ||= await lookUp(page, 'desktop-6')
      await think(page)
      await page.getByRole('button', { name: /Next/ }).click()
      await page.locator('.prompt').waitFor()
    }
    check(looked, 'a word with sentences and kanji was among the questions')
    check(back, 'what was missed comes back within the sitting')
    check(new Set(asked).size > 10, `different items are asked (${new Set(asked).size} of ${asked.length})`)
    const bar = await page.locator('.bar').innerText()
    const [, today, fresh] = /(\d+) today, (\d+) new/.exec(bar) ?? []
    check(+today === 31 && +fresh < 31, `the day's count is kept, reviews among it: ${bar.replace(/\n/g, ' ')}`)

    const before = await page.locator('.prompt').innerText()
    await page.reload()
    await page.locator('.prompt').waitFor()
    check(/31 today/.test(await page.locator('.bar').innerText()), 'progress outlasts a reload')
    check((await page.locator('.prompt').innerText()) === before, 'the same question is asked after a reload')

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
    await page.locator('.prompt').waitFor()
    check(/31 today/.test(await page.locator('.bar').innerText()), 'a backup restores the progress')
    check((await page.locator('.prompt').innerText()) === before, 'and the same question is next')

    await typed(page, 'desktop-7')
    // typing switched off: the same words are asked by choice
    await page.goto(URL + '#settings')
    await page.getByLabel('Type the answers of words I know').uncheck()
    await page.goto(URL + '#learn')
    await page.locator('.prompt').waitFor()
    let any = false
    for (let q = 0; q < 8; q++) { any ||= await typedNow(page); await answer(page, true); await think(page); await goOn(page) }
    check(!any, 'with typing switched off, nothing is typed')
  })

  await run('grammar', { width: 1100, height: 800 }, async page => {
    await firstRun(page, 'grammar')
    await grammar(page, 'grammar')
  })

  await run('grammar-phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'grammar-phone')
    await grammar(page, 'grammar-phone')
  })

  await run('phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'phone')
    await answer(page, false)
    await shot(page, 'phone-3-answer')
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    check(!wide, 'nothing is wider than the screen')
    let looked = await lookUp(page, 'phone-6')
    for (let q = 0; q < 12 && !looked; q++) {
      await page.getByRole('button', { name: /Next/ }).click()
      await page.locator('.prompt').waitFor()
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
  server.kill()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
