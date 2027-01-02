// Every ecom page (public, sign-in, set-up, dashboard, its tabs) at 375 and 1280: a full-page picture each, and a search of the
// page for what shows twice, lies over something else, is cut off, or is a raw key. ecom-out/<width>/*.jpg and ecom-out/audit.json.
import fs from 'node:fs'
import { chromium } from '@playwright/test'
import pg from 'pg'

const BASE = 'http://ecom.localhost:3013'
const OUT = 'phone-out'
const SITE = '00000000-0000-4000-9000-000000000260'
const NONE = '00000000-0000-4000-9000-00000000ffff'
const STEPS = (process.env.ECOM_STEPS || '').split(',').filter(Boolean)
const PUBLIC = ['/', '/pricing', '/apps', '/help', '/partners', '/tools', '/tools/gst-calculator', '/tools/gst-invoice-generator', '/tools/profit-margin-calculator', '/tools/store-policy-generator', '/tools/upi-qr-code-generator', '/accessibility', '/signin', '/signup', '/signup?service=showcase', '/no-such-page', '/claim/made-up-token', `/pay/upi/${NONE}`, `/pay/upi/${NONE}/return`]
const STORE = ['', '/account', '/add-store', '/api-keys', '/billing', '/billing/subscribe', '/business', '/compute', '/delivery', '/documents', '/domains', '/ledger', '/licences', '/messaging', '/partner', '/payouts', '/problems', '/refer', '/services', '/showcase', '/transactions', '/wallet'].map(p => `/dashboard${p}`)
const SHOW = ['', '/services', '/showcase', `/showcase/${SITE}`, `/showcase/${SITE}/analytics`, `/showcase/${SITE}/custom`, `/showcase/${SITE}/domain`, `/showcase/${SITE}/edit`, `/showcase/${SITE}/leads`, '/showcase/edit', '/showcase/leads', '/wallet', '/billing'].map(p => `/dashboard${p}`)
const SETUP = ['/onboard', '/onboard/showcase', '/onboard/success']
// Every app's own page.
const APPS = [...fs.readFileSync('controller-service/src/app/(ecom)/ecom/apps.ts', 'utf8').matchAll(/slug: '([a-z0-9-]+)'/g)].map(m => `/apps/${m[1]}`)
// Selling on marketplaces: the overview, each marketplace and each topic.
const SELL = ['', '/amazon', '/flipkart', '/myntra', '/ajio', '/jiomart', '/ebay', '/stock', '/orders', '/listings', '/profit'].map(p => `/sell${p}`)

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const browser = await chromium.launch()
const phone = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true }
const desk = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }
const state = who => (who === 'guest' ? undefined : `infra/tests/ui-output/${who === 'one' ? 'portal-one' : 'portal'}-state.json`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const report = []

// Runs in the page.
function audit() {
  const out = []
  const seen = el => { const r = el.getBoundingClientRect(); const c = getComputedStyle(el); return r.width > 2 && r.height > 2 && c.visibility !== 'hidden' && Number(c.opacity) > 0.05 && !el.closest('[aria-hidden="true"],.sr-only') ? r : null }
  const own = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim()
  const words = []
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName) || el.closest('svg')) continue
    const text = own(el); if (!text) continue
    const r = seen(el); if (!r) continue
    words.push({ el, text, r, y: r.top + scrollY })
    if (/\b(undefined|NaN|Invalid Date)\b|\[object |\{[a-zA-Z_]+\}/.test(text) || /^[a-z][a-zA-Z]+(\.[a-zA-Z0-9_]+){2,}$/.test(text)) out.push(`raw: ${text.slice(0, 90)}`)
    const c = getComputedStyle(el)
    if (el.scrollWidth > el.clientWidth + 2 && c.overflowX === 'hidden' && c.textOverflow === 'clip' && c.display !== 'inline') out.push(`cut: ${text.slice(0, 70)}`)
  }
  const brand = words.filter(w => /^Jeffi\s+Commerce$/.test(w.text) && !w.el.closest('footer'))
  if (brand.length > 1) out.push(`brand x${brand.length}`)
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const a = words[i], b = words[j]
    if (a.text !== b.text || a.text.length < 5 || !/[a-z]{3}/i.test(a.text) || a.el.contains(b.el)) continue
    if (a.el.closest('table,[role=table]') || a.el.closest('li') !== b.el.closest('li') && a.el.closest('li')) continue
    const near = Math.abs(a.y - b.y) < 110 && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > -260
    const heads = /^H[1-3]$/.test(a.el.tagName) && /^H[1-3]$/.test(b.el.tagName)
    if (near || heads) out.push(`twice: ${a.text.slice(0, 70)} (${a.el.tagName}@${Math.round(a.r.left)},${Math.round(a.y)} ${b.el.tagName}@${Math.round(b.r.left)},${Math.round(b.y)})`)
  }
  const h1 = [...document.querySelectorAll('h1')].filter(seen)
  if (h1.length !== 1) out.push(`h1 x${h1.length}`)
  for (const img of document.images) if (seen(img) && img.complete && !img.naturalWidth) out.push(`broken picture: ${(img.alt || img.src).slice(0, 90)}`)
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`too wide: ${document.documentElement.scrollWidth}`)
  return out.concat(covered('top'))
  // Something else lies over the middle of a button, a link, a field or a line of text in view.
  function covered(at) {
    const hits = []
    for (const { el, text } of words) {
      const r = el.getBoundingClientRect(); const x = r.left + Math.min(r.width / 2, 40), y = r.top + r.height / 2
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
      const top = document.elementFromPoint(x, y)
      if (!top || el.contains(top) || top.contains(el) || getComputedStyle(el).pointerEvents === 'none') continue
      const c = top.closest('label,button,a'); if (c && c.contains(el)) continue
      hits.push(`under (${at}): ${text.slice(0, 50)} < ${top.tagName}.${String(top.className?.baseVal ?? top.className).slice(0, 40)}`)
    }
    return hits.slice(0, 6)
  }
}
// After a scroll: bars that stick must not lie on each other.
function stuck() {
  const bars = [...document.querySelectorAll('*')].filter(e => ['sticky', 'fixed'].includes(getComputedStyle(e).position)).map(e => ({ e, r: e.getBoundingClientRect() })).filter(b => b.r.width > 40 && b.r.height > 10 && b.r.bottom > 0 && b.r.top < innerHeight && getComputedStyle(b.e).visibility !== 'hidden' && Number(getComputedStyle(b.e).opacity) > 0.05)
  const out = []
  for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) {
    const a = bars[i], b = bars[j]; if (a.e.contains(b.e) || b.e.contains(a.e)) continue
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
    if (w > 20 && h > 6) out.push(`bars over each other: ${a.e.tagName}.${String(a.e.className).slice(0, 50)} | ${b.e.tagName}.${String(b.e.className).slice(0, 50)} (${Math.round(w)}x${Math.round(h)})`)
  }
  return out.slice(0, 4)
}

async function visit(context, who, width, path, name) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(`uncaught: ${String(e.message).slice(0, 200)}`))
  const dir = `${OUT}/${width}`; fs.mkdirSync(dir, { recursive: true })
  const shot = async n => page.screenshot({ path: `${dir}/${n}.jpg`, type: 'jpeg', quality: 62, fullPage: true, timeout: 20000 })
  try {
    const res = await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 })
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
    await page.addStyleTag({ content: '*,*::before,*::after{animation-duration:1ms!important;animation-delay:0s!important;transition-duration:1ms!important}' }).catch(() => {})
    // Parts that rise in on the way down are brought in before the picture.
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight && y < 16000; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)) } })
    const low = await page.evaluate(stuck)
    await page.evaluate(() => scrollTo(0, 0)); await sleep(350)
    const found = [...low, ...(await page.evaluate(audit))]
    await shot(name)
    report.push({ name, who, width, path, url: page.url().replace(BASE, ''), status: res?.status(), found, errors: [...errors] })
    const tabs = await page.getByRole('tab').filter({ visible: true }).allInnerTexts().catch(() => [])
    for (let i = 0; i < Math.min(tabs.length, 8); i++) {
      const tab = page.getByRole('tab').filter({ visible: true }).nth(i)
      if ((await tab.getAttribute('aria-selected').catch(() => null)) === 'true') continue
      await tab.click({ timeout: 3000 }).catch(() => {}); await sleep(900)
      const n = `${name}--${tabs[i].toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || i}`
      report.push({ name: n, who, width, path: `${path} [${tabs[i]}]`, url: page.url().replace(BASE, ''), found: await page.evaluate(audit), errors: [...errors] })
      await shot(n)
    }
    if (width === 375) {
      const menu = page.locator('.ecom-console button[aria-expanded], header button[aria-expanded]').filter({ visible: true }).first()
      if (['dashboard', 'onboard', 'home'].includes(name) && (await menu.count())) {
        await menu.click({ timeout: 3000 }).catch(() => {}); await sleep(600)
        await page.screenshot({ path: `${dir}/${name}--menu.jpg`, type: 'jpeg', quality: 62 })
      }
    }
  } catch (e) {
    report.push({ name, who, width, path, url: page.url(), found: [], errors: [`stopped: ${String(e.message || e).split('\n')[0]}`, ...errors] })
  }
  await page.close().catch(() => {})
}

const label = p => p.replace(SITE, 'site').replace(NONE, 'none').replace(/^\//, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/-$/, '') || 'home'
const jobs = []
for (const width of [375, 1280]) for (const [who, paths] of [['guest', [...PUBLIC, ...APPS, ...SELL]], ['one', STORE], ['four', SHOW], ['four', SETUP]]) for (const p of paths) jobs.push({ who, width, path: p, name: `${who === 'four' && !p.startsWith('/onboard') ? 'sc-' : ''}${label(p)}` })
const contexts = {}
for (const who of ['guest', 'one', 'four']) for (const width of [375, 1280]) {
  const c = await browser.newContext({ ...(width === 375 ? phone : desk), locale: 'en-IN', timezoneId: 'Asia/Kolkata', storageState: state(who) })
  await c.addCookies([{ name: 'jeffi_consent', value: 'v1.0.0', url: BASE }])
  contexts[`${who}${width}`] = c
}
await Promise.all([1, 2, 3].map(async () => { for (let j; (j = jobs.shift()); ) await visit(contexts[`${j.who}${j.width}`], j.who, j.width, j.path, j.name) }))
// The store's set-up, step by step: the draft says which one opens.
for (const [i, step] of STEPS.entries()) {
  await db.query(`UPDATE onboarding_drafts SET current_step = $1, data = jsonb_set(data, '{stepId}', to_jsonb($2::text)) WHERE id = '00000000-0000-4000-9000-000000000331'`, [i, step])
  for (const width of [375, 1280]) await visit(contexts[`four${width}`], 'four', width, '/onboard?mode=add-store', `step-${i + 1}-${step}`)
}
await browser.close(); await db.end()
fs.writeFileSync(`${OUT}/audit.json`, JSON.stringify(report, null, 1))
for (const r of report) if (r.found.length || r.errors.length || (r.status ?? 200) >= 400) console.log(`${r.width} ${r.name} ${r.status ?? ''} ${r.url}\n   ${[...r.errors, ...r.found].slice(0, 8).join('\n   ')}`)
console.log(`${report.length} views, ${report.filter(r => r.found.length).length} with something to look at`)
process.exit(0)
