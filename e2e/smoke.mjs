// End to end, in a real browser, against the production build: `npm run build`, then `npm run e2e`.
// Needs Playwright where Node finds it (it is not a dependency of the app).
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
function rights(form, isKanji) {
  const out = new Set()
  if (isKanji) {
    const row = kanji.indexOf(form)
    out.add(index.k.g[row])
    out.add([index.k.on[row].split(',')[0], index.k.kun[row].split(',')[0].replace(/\.(.+)$/, '($1)')].filter(Boolean).join('\u3000'))
  } else index.w.f.forEach((f, row) => { if (f === form) { out.add(index.w.g[row]); for (const r of index.w.r[row].split('|')) out.add(r) } })
  return out
}

/** Answers the question on screen: the right choice when `right`, else "don't know". Returns what was asked. */
async function answer(page, right) {
  const prompt = page.locator('.prompt')
  const form = await prompt.innerText(), ok = rights(form, await prompt.evaluate(el => el.classList.contains('kanji')))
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
    let back = false
    for (let q = 0; q < 30; q++) {
      const form = await page.locator('.prompt').innerText()
      if (form === first) back = true
      asked.push(await answer(page, true))
      if (q === 3) await shot(page, 'desktop-4-right')
      await think(page)
      await page.getByRole('button', { name: /Next/ }).click()
      await page.locator('.prompt').waitFor()
    }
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
  })

  await run('phone', { width: 390, height: 844 }, async page => {
    await firstRun(page, 'phone')
    await answer(page, false)
    await shot(page, 'phone-3-answer')
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    check(!wide, 'nothing is wider than the screen')
    await page.getByRole('button', { name: /Next/ }).click()
    await page.locator('.prompt').waitFor()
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
