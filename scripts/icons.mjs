// Draws the app icons (public/icon-192.png, icon-512.png, apple-touch-icon.png) with a headless Chromium.
// Run by hand when the icon changes: `npm run icons`. Needs Playwright where Node can find it.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')

const page = (size) => `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; }
  div { width: ${size}px; height: ${size}px; background: #b5442c; color: #faf8f4; display: grid; place-items: center;
        font: 700 ${size * 0.56}px/1 "Noto Serif CJK JP", "Noto Sans CJK JP", "Hiragino Mincho ProN", serif; }
  span { transform: translateY(-3%); }
</style><div><span>験</span></div>`

const browser = await chromium.launch()
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  const p = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await p.setContent(page(size))
  await p.screenshot({ path: path.join(out, name) })
  await p.close()
}
await browser.close()
console.log('icons written to', out)
