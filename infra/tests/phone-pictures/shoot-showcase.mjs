#!/usr/bin/env node
// Photographs the made-up shops of seed-showcase.ts on the showcase app, for .github/workflows/phone-pictures.yml:
//   node infra/tests/phone-pictures/shoot-showcase.mjs [port]
// Writes phone-out/showcase/<slug>-375.png and <slug>-1280.png (the whole page, after every section and picture has
// loaded) and all-375.html, the phones side by side. A shop that fails is a line in the log; the exit code stays 0.
// The pages keep their pictures at our CDN's stock/pexels-<id>.webp (seed-showcase.ts); here each is served from its
// fixed Pexels address instead, so nothing is uploaded and no key is needed.
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const PORT = Number(process.argv[2]) || 3014
const OUT = path.join('phone-out', 'showcase')
const SHOPS = JSON.parse(fs.readFileSync(path.join('infra', 'tests', 'ui-output', 'showcase-shops.json'), 'utf8'))
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36'
const STOCK = /\/stock\/pexels-(\d+)\.webp/
const sleep = ms => new Promise(r => setTimeout(r, ms))
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const photos = new Map()
async function photo(id, w) {
  const key = `${id}:${w}`
  if (!photos.has(key)) photos.set(key, fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`).then(async r => {
    if (!r.ok) throw new Error(`pexels ${id}: ${r.status}`)
    return { body: Buffer.from(await r.arrayBuffer()), contentType: r.headers.get('content-type') || 'image/jpeg' }
  }))
  return photos.get(key)
}

/** A picture request, direct or through the app's optimizer (/_next/image?url=…&w=…): its Pexels id and width. */
function stockOf(u) {
  const url = new URL(u)
  const src = url.pathname === '/_next/image' ? url.searchParams.get('url') || '' : u
  const m = STOCK.exec(src)
  return m ? { id: m[1], w: Math.min(Number(url.searchParams.get('w')) || 1200, 1920) } : null
}

async function context(browser, width) {
  const phone = width < 768
  const c = await browser.newContext({
    viewport: { width, height: phone ? 812 : 900 }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, userAgent: phone ? UA : undefined,
    locale: 'en-IN', timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce',
  })
  await c.route(r => STOCK.test(decodeURIComponent(r.href)), async route => {
    const s = stockOf(route.request().url())
    if (!s) return route.continue()
    try { await route.fulfill({ status: 200, ...(await photo(s.id, s.w)), headers: { 'cache-control': 'max-age=3600' } }) } catch { await route.abort() }
  })
  return c
}

/** Down the page until it stops growing (sections load as they come near), then every picture loaded, then back up. */
async function settle(page) {
  let last = 0
  for (let i = 0, still = 0; i < 80 && still < 3; i++) {
    const { y, h } = await page.evaluate(() => { window.scrollBy(0, Math.round(innerHeight * 0.8)); return { y: scrollY + innerHeight, h: document.documentElement.scrollHeight } })
    await sleep(350)
    still = y >= h && h === last ? still + 1 : 0
    last = h
  }
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
  await page.evaluate(async () => {
    const imgs = [...document.images]
    imgs.forEach(i => { i.loading = 'eager' })
    await Promise.race([Promise.all(imgs.map(i => (i.complete ? null : new Promise(r => { i.addEventListener('load', r); i.addEventListener('error', r) })))), new Promise(r => setTimeout(r, 15_000))])
    // Loaded is not drawn yet: a large picture decodes later, and the shot had an empty box.
    await Promise.race([Promise.all(imgs.map(i => i.decode().catch(() => null))), new Promise(r => setTimeout(r, 15_000))])
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
  await sleep(500)
  return page.evaluate(() => ({ pictures: document.images.length, broken: [...document.images].filter(i => !i.naturalWidth).length, sections: document.querySelectorAll('main > *, [data-section]').length }))
}

async function shoot(ctx, s, width) {
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e.message || e).split('\n')[0]))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  const file = `${s.slug}-${width}.png`
  try {
    const host = `http://site-${s.slug}.localhost:${PORT}`
    await ctx.addCookies([{ name: 'jeffi_consent', value: 'v1.0.0', url: host }])
    const res = await page.goto(`${host}/`, { waitUntil: 'load', timeout: 90_000 })
    const seen = await settle(page)
    await page.screenshot({ path: path.join(OUT, file), fullPage: true })
    console.log(`${res?.status() ?? '-'}  ${file.padEnd(34)} ${s.designName} · ${seen.pictures} pictures${seen.broken ? `, ${seen.broken} BROKEN` : ''}${errors.length ? `  console: ${errors.slice(0, 2).join(' | ')}` : ''}`)
    return { file, status: res?.status() ?? null, ...seen, errors }
  } catch (e) {
    console.log(`-    ${file.padEnd(34)} ERR ${String(e.message || e).split('\n')[0]}`)
    return { file, error: String(e.message || e).split('\n')[0], errors }
  } finally {
    await page.close().catch(() => {})
  }
}

fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const results = []
for (const width of [375, 1280]) {
  const ctx = await context(browser, width)
  for (const s of SHOPS) results.push({ slug: s.slug, width, ...(await shoot(ctx, s, width)) })
  await ctx.close()
}
await browser.close()

const cards = SHOPS.map(s => `<figure><figcaption><b>${esc(s.name)}</b><span>${esc(s.kind)}</span><span>${esc(s.designName)} · ${esc(s.look)} · ${esc(s.colours)}</span><a href="${s.slug}-1280.png">desktop</a></figcaption><img src="${s.slug}-375.png" width="375" alt="${esc(s.name)}"></figure>`).join('\n')
fs.writeFileSync(path.join(OUT, 'all-375.html'), `<!doctype html><meta charset="utf-8"><title>Showcase shops at 375</title>
<style>body{margin:0;font:14px system-ui,sans-serif;background:#eee}main{display:flex;gap:24px;padding:24px;align-items:flex-start;overflow-x:auto}
figure{margin:0;flex:0 0 375px}figcaption{position:sticky;top:0;background:#eee;padding:8px 0;display:flex;flex-direction:column;gap:2px}
figcaption span{color:#555}img{display:block;width:375px;height:auto;box-shadow:0 1px 6px #0003;background:#fff}</style>
<main>
${cards}
</main>\n`)
fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify({ at: new Date().toISOString(), port: PORT, shops: SHOPS, results }, null, 1))
console.log(`${results.length} pictures, ${results.filter(r => r.error).length} failed, ${results.filter(r => r.broken).length} with broken pictures`)
process.exit(0)
