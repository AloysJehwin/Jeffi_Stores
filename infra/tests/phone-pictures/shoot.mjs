#!/usr/bin/env node
// Photographs walks/<app>.json at phone width, for .github/workflows/phone-pictures.yml:
//   node infra/tests/phone-pictures/shoot.mjs admin        (or: controller portal)
// Writes phone-out/<walk>/*.png and phone-out/<walk>/shots.json, in the form of infra/scripts/razer/box-shots.mjs. A walk that
// fails is a line in the log; the others go on and the exit code stays 0.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { walksOf, walkPage } from '../../scripts/razer/box-steps.mjs'

const HOSTS = { documents: 'http://purchaseorder.localhost:3102', admin: 'http://admin.localhost:3011', controller: 'http://controller.localhost:3013', portal: 'http://ecom.localhost:3013', storefront: 'http://localhost:3010', 'storefront-abroad': 'http://localhost:3010', 'business-abroad': 'http://localhost:3012' }
const OUT = 'phone-out'
const W = 375
// The phone of box-shots.mjs.
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36'
const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const say = r => console.log(`${String(r.status ?? '-').padEnd(4)} ${r.file.padEnd(44)} open: ${r.layers.join(' + ') || '-'}${r.overflowX || r.wide.length ? `  too wide: ${r.overflowX ?? r.wide.join(', ')}` : ''}${/\/(login|signin|signup)\b/.test(r.url) ? '  SIGNED OUT' : ''}${r.error ? `  ERR ${r.error}` : ''}`)

const apps = process.argv.slice(2)
if (!apps.length || apps.some(a => !HOSTS[a])) { console.error(`usage: shoot.mjs ${Object.keys(HOSTS).join(' | ')}`); process.exit(2) }

async function shoot(context, app, walk) {
  const dir = path.join(OUT, walk.name)
  fs.mkdirSync(dir, { recursive: true })
  const errors = []
  const keep = s => { if (errors.length < 20) errors.push(String(s).slice(0, 2000)) }
  let results = []
  // A name ending in -320 is photographed at that width.
  const width = Number(walk.name.match(/-(\d{3,4})$/)?.[1]) || W
  const page = await context.newPage()
  if (width !== W) await page.setViewportSize({ width, height: 812 })
  page.on('console', m => { if (m.type() === 'error') keep(`${m.text()} (${m.location()?.url ?? ''})`) })
  page.on('pageerror', e => keep(`uncaught: ${e.stack || e.message || e}`))
  try {
    const res = await page.goto(HOSTS[app] + walk.path, { waitUntil: 'load', timeout: 90_000 })
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await sleep(400)
    results = await walkPage(page, walk, { file: s => `${walk.name}__${s}-${width}.png`, dir, width, status: res?.status() ?? null, errors: () => [...errors], audit: true, pictures: true })
  } catch (e) {
    results = [{ file: walk.name, path: walk.path, width, status: null, url: page.url(), layers: [], overflowX: null, wide: [], error: String(e.message || e).split('\n')[0] }]
  }
  await page.close().catch(() => {})
  fs.writeFileSync(path.join(dir, 'shots.json'), JSON.stringify({ app, base: HOSTS[app], at: new Date().toISOString(), results, details: {}, links: {} }, null, 1))
  results.forEach(say)
  return results
}

const browser = await chromium.launch({ args: [`--user-agent=${UA}`] })
const all = []
for (const app of apps) {
  const context = await browser.newContext({
    viewport: { width: W, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA,
    locale: 'en-IN', timezoneId: 'Asia/Kolkata', storageState: app === 'documents' ? undefined : `infra/tests/ui-output/${app.replace('-abroad', '')}-state.json`,
  })
  // A made-up Slack workspace: the window with its channels, and nothing leaves the machine.
  await context.route(/\/api\/controller\/team-hub\/slack(\?|$)/, r => (r.request().method() === 'GET' ? r.fulfill({ json: { status: { connected: true, team: 'Test workspace', channel: { id: 'C1', name: 'test-alerts' } }, channels: [{ id: 'C1', name: 'test-alerts', private: false }, { id: 'C2', name: 'test-team', private: true }] } }) : r.abort()))
  // The admin's first-visit tour would cover half the page.
  await context.route(/\/api\/admin\/tours(\?|$)/, r => (r.request().method() === 'GET' ? r.fulfill({ json: { progress: {}, autoStart: false } }) : r.continue()))
  const walks = (process.env.WALKS || app).split(',').filter(n => n === app || n.startsWith(`${app}-r`)).flatMap(n => JSON.parse(fs.readFileSync(path.join(here, 'walks', `${n}.json`), 'utf8'))).map(w => walksOf(JSON.stringify([w]))[0])
  // Names starting with "guest": nobody is signed in.
  // Names with "-desk-": a computer's browser, for the forms a phone is sent away from.
  const desk = await browser.newContext({ viewport: { width: 1280, height: 812 }, deviceScaleFactor: 2, hasTouch: true, userAgent: UA.replace('Linux; Android 14; Pixel 8', 'Macintosh; Intel Mac OS X 10_15_7').replace('Mobile ', ''), locale: 'en-IN', timezoneId: 'Asia/Kolkata', storageState: app === 'documents' ? undefined : `infra/tests/ui-output/${app.replace('-abroad', '')}-state.json` })
  await desk.route(/\/api\/admin\/tours(\?|$)/, r => (r.request().method() === 'GET' ? r.fulfill({ json: { progress: {}, autoStart: false } }) : r.continue()))
  const guest = await browser.newContext({ viewport: { width: W, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  // The shop's cookie question is answered; it would cover half of every page.
  for (const c of [context, guest, desk]) await c.addCookies([{ name: 'jeffi_consent', value: 'v1.0.0', url: HOSTS[app] }])
  // Two at a time; the portal's walks share one draft, so one by one.
  await Promise.all((app === 'portal' ? [1] : [1, 2]).map(async () => { for (let w; (w = walks.shift()); ) all.push(...(await shoot(w.name.startsWith('guest') ? guest : w.name.includes('-desk-') ? desk : context, app, w))) }))
  await context.close()
  await guest.close()
  await desk.close()
}
await browser.close()
const bad = all.filter(r => r.error).length
console.log(`${all.length} pictures, ${bad} stopped or failed, ${all.filter(r => r.overflowX || r.wide.length).length} too wide, ${all.filter(r => r.console).length} with console errors`)
process.exit(0)
