// shots: Playwright on the box against the test store (or a preview), through a local edge as live's (box.mjs).
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import path from 'node:path'
import { createRequire } from 'node:module'
import { slot, ROOT, SECRET, TOOLS, EDGE, ROOT_DOMAIN, SLUG, ABROAD, HOSTS, hostsOf, MAILPIT, OWNER, RUNNER, PLAYWRIGHT, log, die, sleep, sh, ok, slugOf, readJson, writeJson, mins, checkBranch, lockOrSay, previewAlive, previewDied, tombOf, previewFile, touchPreview, previews, docker } from './box-lib.mjs'
import { phoneFacts } from './box-audit.mjs'
import { walkPage, walksOf } from './box-steps.mjs'

// ── the local edge: https for the test store's hosts on the box, as live's edge would, cert header included ─────────
export function edgeTls() {
  const key = `${SECRET}/edge.key`, crt = `${SECRET}/edge.pem`
  if (!fs.existsSync(crt)) {
    ok('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', crt, '-days', '3650',
      '-subj', '/CN=jeffi-runs-edge', '-addext', `subjectAltName=DNS:*.${ROOT_DOMAIN},DNS:*.business.${ROOT_DOMAIN}`])
    fs.chmodSync(key, 0o600)
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) }
}

// A store's owner's client certificate, public part only, as the headers live's edge passes on. Read on the box, kept on
// the box (mode 600), never printed.
export function ownerCertHeaders({ refresh = false, abroad = false } = {}) {
  const f = `${SECRET}/owner-cert${abroad ? '-abroad' : ''}.json`
  const cached = readJson(f)
  if (cached && !refresh && Date.now() - cached.at < 86400000) return cached.headers
  const r = spawnSync('sudo', ['-n', '/usr/local/sbin/test-store', 'certificate', ...(abroad ? ['abroad'] : [])], { maxBuffer: 1 << 22 })
  const pass = /password:\s*(\S+)/.exec(r.stderr.toString())?.[1]
  if (r.status !== 0 || !pass || !r.stdout.length) throw new Error('could not read the owner certificate (sudo test-store certificate)')
  let pem = ''
  for (const extra of [[], ['-legacy']]) {
    const o = spawnSync('openssl', ['pkcs12', ...extra, '-nokeys', '-clcerts', '-passin', 'env:P12'], { input: r.stdout, env: { ...process.env, P12: pass } })
    if (o.status === 0) { pem = o.stdout.toString(); break }
  }
  if (!pem) throw new Error('could not open the owner certificate')
  const x = new crypto.X509Certificate(pem)
  const cn = /CN=([^\n,]+)/.exec(x.subject)?.[1] ?? OWNER
  const headers = {
    'x-forwarded-tls-client-cert': x.raw.toString('base64').replace(/\+/g, '%2B'),
    'x-forwarded-tls-client-cert-info': encodeURIComponent(`Subject="CN=${cn}";SerialNumber="${BigInt(`0x${x.serialNumber}`)}"`),
  }
  writeJson(f, { at: Date.now(), headers }, 0o600)
  return headers
}

/** The runner's own made-up certificate on the test store's controller, its serial worked out from the owner's as
 *  infra/deploy/test-store/provision.ts (runnerCertificate) does when it registers it. */
export function runnerCertHeaders(owner = ownerCertHeaders()) {
  const dec = /SerialNumber="(\d+)"/.exec(decodeURIComponent(owner['x-forwarded-tls-client-cert-info']))[1]
  const serial = `7e${crypto.createHash('sha256').update(`runner:${BigInt(dec).toString(16)}`).digest('hex').slice(0, 30)}`
  return { 'x-forwarded-tls-client-cert-info': encodeURIComponent(`Subject="CN=${RUNNER}";SerialNumber="${BigInt(`0x${serial}`)}"`) }
}

/** The deployed controller's own address on the box: its edge answers no ecom address, the portal's pages do. */
function deployedController() {
  const ip = docker(['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', 'jeffi-test-controller-1']).stdout?.trim().split(' ')[0]
  if (!/^[\d.]+$/.test(ip ?? '')) die('the test store has no running controller', 1)
  return { host: ip, port: 3000 }
}

/** https://<test store host> → the box's edge (or a preview's port, or { host, port }), with the forwarded headers
 *  live's edge adds. */
export async function startEdge({ routes = {}, onUse, deployedApi = false, abroad = false, member = RUNNER } = {}) {
  // The controller takes the Indian store's certificate; each admin its own store's.
  const at = h => `${h}.${ROOT_DOMAIN}`
  const home = ownerCertHeaders()
  const certs = { [at(HOSTS.admin)]: home, [at(HOSTS.controller)]: member === RUNNER ? runnerCertHeaders(home) : home, ...(abroad && { [at(hostsOf(ABROAD).admin)]: ownerCertHeaders({ abroad }) }) }
  // --deployed-api: a preview serves its pages, the deployed store its /api/ (same host, same database).
  const target = (host, url = '') => {
    const to = deployedApi && url.startsWith('/api/') ? EDGE : routes[host] ?? EDGE
    return typeof to === 'object' ? to : { host: '127.0.0.1', port: to }
  }
  const fwd = (req, host) => {
    const h = { ...req.headers }
    for (const k of Object.keys(h)) if (k.startsWith('x-forwarded-') || k === 'x-real-ip') delete h[k]
    Object.assign(h, { 'x-forwarded-proto': 'https', 'x-forwarded-port': '443', 'x-forwarded-host': host, 'x-forwarded-for': '127.0.0.1', 'x-real-ip': '127.0.0.1' })
    if (certs[host]) Object.assign(h, certs[host])
    // A request that outlives its page (a keepalive fetch, a beacon) is sent by the browser itself: its launch user agent
    // covers the user agent but not these hints, which still name the box's Linux. Give it the device's, as its pages send.
    if (/Android/.test(h['user-agent'] || '')) Object.assign(h, { 'sec-ch-ua-platform': '"Android"', 'sec-ch-ua-mobile': /Mobile/.test(h['user-agent']) ? '?1' : '?0' })
    return h
  }
  const server = https.createServer(edgeTls(), (req, res) => {
    const host = (req.headers.host || '').split(':')[0]
    onUse?.(host)
    const up = http.request({ ...target(host, req.url), method: req.method, path: req.url, headers: fwd(req, host) }, r => {
      const headers = { ...r.headers }
      for (const k of ['connection', 'keep-alive', 'transfer-encoding']) delete headers[k]
      res.writeHead(r.statusCode, headers)
      r.pipe(res)
      r.on('close', () => { if (!r.complete) res.destroy() })
    })
    up.on('error', e => {
      if (res.headersSent || res.destroyed) return res.destroy()
      res.writeHead(502).end(`edge: ${e.message}`)
    })
    // A page that is left closes its side; without this its open streams stay open at the store, which refuses the 501st
    // (429 max connections reached). After a finished answer there is nothing left to close.
    res.on('close', () => up.destroy())
    req.pipe(up)
  })
  server.on('upgrade', (req, socket, head) => {
    const host = (req.headers.host || '').split(':')[0]
    const up = net.connect(target(host), () => {
      const h = fwd(req, host)
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
      if (head?.length) up.write(head)
      socket.pipe(up).pipe(socket)
    })
    up.on('error', () => socket.destroy())
    socket.on('error', () => up.destroy())
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { port: server.address().port, close: () => server.close() }
}

// ── shots: Playwright on the box with the system Chrome ───────────────────────────────────────────────────────────
export async function playwright() {
  const want = `${TOOLS}/node_modules/playwright-core/package.json`
  if (readJson(want)?.version !== PLAYWRIGHT) {
    const release = await lockOrSay('tools', { wait: 600 }, '… waiting for the tools install')
    try {
      fs.mkdirSync(TOOLS, { recursive: true })
      writeJson(`${TOOLS}/package.json`, { name: 'jeffi-runs-tools', private: true, dependencies: { 'playwright-core': PLAYWRIGHT } })
      const r = sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: TOOLS, env: { ...process.env, ...JOB_ENV } })
      if (r.status !== 0) die(`could not install playwright-core: ${r.stderr}`, 1)
    } finally { release() }
  }
  return createRequire(`${TOOLS}/`)('playwright-core')
}

export const DEVICE = {
  375: { width: 375, height: 812, dpr: 3 },
  360: { width: 360, height: 780, dpr: 3 },
  390: { width: 390, height: 844, dpr: 3 },
  412: { width: 412, height: 915, dpr: 2.625 },
  768: { width: 768, height: 1024, dpr: 2 },
}
export const UA = w => w < 600
  ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36'
  : 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36'

export async function mailCode(email, since) {
  for (let i = 0; i < 60; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/messages?limit=30`).then(x => x.json()).catch(() => null)
    const m = r?.messages?.find(m => m.To?.some(t => t.Address?.toLowerCase() === email.toLowerCase()) && Date.parse(m.Created) >= since - 2000 && /\b\d{6}\b/.test(m.Subject))
    if (m) return /\b(\d{6})\b/.exec(m.Subject)[1]
    await sleep(1000)
  }
  throw new Error(`no sign-in code for ${email} in the box's mailbox`)
}

export function totp(secret, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secret.replace(/\s|=/g, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const h = crypto.createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0')
}
// The message with its %s/%o arguments filled in, as devtools shows it: React passes the component stack as arguments.
export async function consoleText(m) {
  const show = v => typeof v === 'string' ? v : JSON.stringify(v)
  try {
    const args = await Promise.all(m.args().map(a => a.jsonValue().catch(() => '?')))
    if (typeof args[0] !== 'string') return m.text()
    let i = 1
    const text = args[0].replace(/%[sdifoOc]/g, t => i >= args.length ? t : t === '%c' ? (i++, '') : show(args[i++]))
    return [text, ...args.slice(i).map(show)].join(' ')
  } catch { return m.text() }
}

// A saved sign-in whose session-guard refresh is due would bind again with a new key: its signing key lives in
// IndexedDB, which storageState does not keep, so the store refuses it (409 on /api/auth/rt, twice). Sign in afresh.
export function bindDue(stateKey) {
  try {
    const items = readJson(stateKey, {}).origins?.flatMap(x => x.localStorage ?? []) ?? []
    const u = JSON.parse(items.find(x => x.name === '_app_b')?.value || 'null')?.u
    return typeof u === 'number' && u < Date.now() + 60000
  } catch { return false }
}

export async function freshWindow() { const left = 30 - (Math.floor(Date.now() / 1000) % 30); if (left < 6) await sleep((left + 1) * 1000) }
export const mfaFile = `${SECRET}/mfa.json`
export const mfaGet = key => readJson(mfaFile, {})[key]
export const mfaSet = (key, secret) => writeJson(mfaFile, { ...readJson(mfaFile, {}), [key]: secret }, 0o600)

// The only account the runner may give a second factor: never admin@jeffistores.in, nor anyone's real account.
export const runnerOwned = email => email.toLowerCase() === RUNNER

/** The store admin's own form: email code from the box's mailbox, then a second factor: the TOTP this runner enrolled,
 *  else a code by email, else a new TOTP (its secret kept on the box). A passkey prompt is passed by "Try another way". */
export async function adminSignIn(page, base, email) {
  const key = `${new URL(base).host}|${email}`
  const visible = loc => loc.first().isVisible().catch(() => false)
  const button = name => page.getByRole('button', { name }).filter({ visible: true }).first()
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.locator('input[type=email]').fill(email)
  let since = Date.now()
  await page.locator('button[type=submit]').first().click()
  await page.waitForSelector('input[placeholder="000000"]', { timeout: 60000 })
  await page.locator('input[placeholder="000000"]').first().fill(await mailCode(email, since))
  await page.locator('button[type=submit]').first().click()
  let tried = ''
  for (let round = 0; round < 15; round++) {
    await sleep(1500)
    if (!/\/login/.test(new URL(page.url()).pathname)) return
    const text = await page.locator('body').innerText().catch(() => '')
    const enrol = page.locator('#enroll_code')
    if (!runnerOwned(email) && (await visible(enrol) || /choose how to secure your account/i.test(text))) throw new Error(`${email} has no second factor yet; the runner enrols one only on its own account (${RUNNER})`)
    if (await visible(enrol)) {
      const secret = (await page.locator('p:has-text("Enter this secret manually") span.font-mono').first().textContent()).trim()
      mfaSet(key, secret)
      await freshWindow()
      await enrol.fill(totp(secret))
      await button(/confirm and finish setup/i).click()
      await button(/continue to dashboard/i).click({ timeout: 30000 }).catch(() => {})
      continue
    }
    if (await visible(button(/use an authenticator app$/i))) { await button(/use an authenticator app$/i).click(); continue }
    const codeBox = page.locator('input[placeholder="000000"]:visible').first()
    if (await visible(codeBox) && /code sent to|email/i.test(text) && tried === 'email') {
      await codeBox.fill(await mailCode(email, since))
      await button(/verify|continue/i).click()
      tried = 'email-sent'
      continue
    }
    if (await visible(codeBox) && mfaGet(key) && tried !== 'totp') {
      await freshWindow()
      await codeBox.fill(totp(mfaGet(key)))
      await button(/verify|continue/i).click()
      tried = 'totp'
      continue
    }
    if (await visible(button(/try another way/i))) { await button(/try another way/i).click(); continue }
    if (!mfaGet(key) && await visible(button(/send a code to (your )?email/i)) && tried !== 'email') {
      since = Date.now()
      await button(/send a code to (your )?email/i).click()
      tried = 'email'
      continue
    }
    if (mfaGet(key) && await visible(button(/use authenticator code/i))) { await button(/use authenticator code/i).click(); continue }
    throw new Error(`no second factor this runner can use for ${email} (passkey only?); sign in as another member with --as <email>`)
  }
  throw new Error('admin sign-in did not finish')
}

/** The controller's form: email code, then a TOTP (enrolled on first use; its onboarding's other steps are filled or
 *  skipped). Recovery codes it shows are kept beside the TOTP secret. */
export async function controllerSignIn(page, base, email) {
  const host = new URL(base).host
  const key = `${host}|${email}`
  // First sign-in asks for a passkey, with no skip: Chrome's virtual authenticator makes one whose key lives only in
  // this browser context and is thrown away with it. Later sign-ins use the TOTP.
  if (runnerOwned(email)) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  }
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  const since = Date.now()
  // Filled before React takes the page over, the field is emptied again: once more, while it stands empty.
  for (let i = 0; ; i++) {
    await page.locator('#email').fill(email)
    await page.locator('button[type=submit]').first().click()
    const asked = await page.waitForSelector('input[placeholder="000000"]', { timeout: i < 5 ? 10000 : 60000 }).catch(e => { if (i >= 5) throw e })
    if (asked) break
    if (await page.locator('#email').inputValue().catch(() => email)) { await page.waitForSelector('input[placeholder="000000"]', { timeout: 60000 }); break }
  }
  await page.locator('input[placeholder="000000"]').first().fill(await mailCode(email, since))
  await page.locator('button[type=submit]').first().click()
  for (let round = 0; round < 12; round++) {
    await page.waitForLoadState('domcontentloaded')
    await sleep(1500)
    // Still checking the last code: a preview compiles that route first.
    await page.locator('button[type=submit]:disabled', { hasText: /verifying/i }).first().waitFor({ state: 'detached', timeout: 90000 }).catch(() => {})
    if (!/^\/(login|controller-login)/.test(new URL(page.url()).pathname)) return
    const text = (await page.locator('main, body').first().innerText().catch(() => '')).toLowerCase()
    const secretEl = page.locator('.font-mono').filter({ hasText: /^[A-Z2-7 ]{16,}$/ }).first()
    const setUp = page.getByRole('button', { name: /set up.*(authenticator|app|totp)/i })
    if (!runnerOwned(email) && (await secretEl.isVisible().catch(() => false) || await setUp.isVisible().catch(() => false))) throw new Error(`${email} has no controller second factor yet; the runner enrols one only on its own account (${RUNNER})`)
    if (await secretEl.isVisible().catch(() => false)) {
      const secret = (await secretEl.textContent()).replace(/\s/g, '')
      mfaSet(key, secret)
      await freshWindow()
      await page.locator('input[placeholder="000000"]:visible').first().fill(totp(secret))
      await page.locator('button[type=submit]:visible').first().click()
      continue
    }
    if (await setUp.isVisible().catch(() => false)) { await setUp.click(); continue }
    const codeBox = page.locator('input[placeholder="000000"]:visible').first()
    if (await codeBox.isVisible().catch(() => false)) {
      const secret = mfaGet(key)
      if (!secret) throw new Error(`${email} already has a second factor on the controller this runner did not set up`)
      await freshWindow()
      await codeBox.fill(totp(secret))
      await page.locator('button[type=submit]:visible').first().click()
      continue
    }
    const useApp = page.getByRole('button', { name: /use (an )?authenticator (app|code)/i }).filter({ visible: true }).first()
    if (mfaGet(key) && await useApp.isVisible().catch(() => false)) { await useApp.click(); continue }
    const passkey = page.getByRole('button', { name: /create a passkey/i }).filter({ visible: true }).first()
    if (runnerOwned(email) && await passkey.isVisible().catch(() => false)) { await passkey.click(); await sleep(2000); continue }
    const show = page.getByRole('button', { name: /show my recovery codes/i }).filter({ visible: true }).first()
    if (await show.isVisible().catch(() => false)) { await show.click(); continue }
    const name = page.locator('#ob-name:visible, input#name:visible, input[name=name]:visible').first()
    if (await name.isVisible().catch(() => false)) { if (!(await name.inputValue())) await name.fill('Runner'); await page.locator('button[type=submit]:visible').first().click(); continue }
    const codes = page.locator('ul.font-mono li, .font-mono').filter({ hasText: /^[A-Z0-9]{4,6}-[A-Z0-9]{4,6}$/ })
    if (await codes.count()) mfaSet(`${key}|recovery`, (await codes.allTextContents()).join(' '))
    const terms = page.locator('input[type=checkbox]:visible')
    for (const c of await terms.all()) await c.check().catch(() => {})
    const next = page.getByRole('button', { name: /skip|later|continue|accept|agree|done|finish|saved/i }).filter({ visible: true }).first()
    if (await next.isVisible().catch(() => false) && await next.isEnabled().catch(() => false)) { await next.click(); continue }
    // Setup done: the app may still be compiling the page it goes to next (a preview runs next dev).
    if (await page.waitForURL(u => !/^\/(login|controller-login)/.test(new URL(u).pathname), { timeout: 60000 }).then(() => true, () => false)) return
    throw new Error(`controller sign-in stuck at: ${text.slice(0, 200)}`)
  }
  throw new Error('controller sign-in did not finish')
}

// Shopper and business: the sign-in page's own calls, with an email code from the box's mailbox.
const postFrom = page => (url, body) => page.evaluate(async ([url, body]) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}, [url, body])
async function emailCodeSignIn(page, base, email, { path, userType, login, what }) {
  await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 240000 })
  const post = postFrom(page)
  const since = Date.now()
  const sent = await post('/api/auth/send-otp', { email, channel: 'email', isSignup: false, ...(userType && { userType }) })
  if (sent.status !== 200) throw new Error(`no code sent to ${email} (${sent.status}): ${sent.body.userNotFound ? `no ${what} account` : sent.body.error || ''}`)
  const otp = await mailCode(email, since)
  const res = await post(login, { email, otp, policiesAccepted: sent.body.requiresPolicyAcceptance ? true : undefined })
  if (res.status !== 200 || res.body.isNewUser) throw new Error(`${what} sign-in refused (${res.status}): ${res.body.isNewUser ? 'no account' : res.body.error || ''}`)
  return res.body
}

export const storefrontSignIn = (page, base, email) => emailCodeSignIn(page, base, email, { path: '/login', login: '/api/auth/login', what: 'shopper' })

// Only an approved business gets in.
export async function businessSignIn(page, base, email) {
  const r = await emailCodeSignIn(page, base, email, { path: '/signin', userType: 'business', login: '/api/business/login', what: 'business' })
  if (r.approvalStatus && r.approvalStatus !== 'approved') throw new Error(`${email}'s business account is ${r.approvalStatus}`)
}

// A shop owner in the portal: a new address gets its account with the first code, as anyone's does.
export async function portalSignIn(page, base, email) {
  await page.goto(`${base}/signin`, { waitUntil: 'load', timeout: 240000 })
  const post = postFrom(page), who = { email, name: 'Test Runner' }, since = Date.now()
  const sent = await post('/api/ecom/auth/send-otp', who)
  if (sent.status !== 200) throw new Error(`no code sent to ${email} (${sent.status}): ${sent.body.error || ''}`)
  const res = await post('/api/ecom/auth/verify-otp', { ...who, otp: await mailCode(email, since), acceptTerms: true })
  if (res.status !== 200) throw new Error(`owner sign-in refused (${res.status}): ${res.body.error || ''}`)
}

export const SIGN_IN = { admin: adminSignIn, controller: controllerSignIn, business: businessSignIn, storefront: storefrontSignIn, portal: portalSignIn }
export const LOGIN_PATH = { admin: /^\/login/, controller: /^\/(login|controller-login)/, business: /^\/(business\/)?signin/, storefront: /^\/([a-z]{2}\/)?login/, portal: /^\/(signin|signup)/ }

// Detail pages a list leads to, recorded in shots.json for `run.mjs shots --paths-from`: from the list's own links (the
// admin's orders, products and customers render theirs, as tables at 1280) or the JSON rows it loads (quotations, the
// shopper apps). The test store's database is never read for them.
const ENTITIES = 'orders|products|customers|quotations'
const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const DETAIL = {
  admin: { orders: r => `/orders/${r.id}/view`, products: r => `/products/${r.id}/view`, customers: r => `/customers/${r.id}/view`, quotations: r => `/quotations/${r.id}/view` },
  shop: { orders: r => `/account/orders/${r.id}`, products: r => r.slug && `/products/${r.slug}` },
}
const detailOf = app => (app === 'admin' ? DETAIL.admin : app === 'storefront' || app === 'business' ? DETAIL.shop : {})
const LIST_API = new RegExp(`^/api/(?:admin/|business/)?(${ENTITIES})/?$`)
// A path without the app's own prefix (/admin/orders → /orders); string work, so --app never becomes a pattern.
// --css: a stylesheet laid over every page, to see and measure a change of style before anything is built.
function dress(css) {
  addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style')
    s.textContent = css
    document.body.append(s)
  })
}

// --mirrored: the page a second time with <html dir="rtl">, set before the first paint, and what did not mirror.
function turnAround() {
  const turn = () => { const h = document.documentElement; if (h && h.dir !== 'rtl') h.dir = 'rtl' }
  turn()
  new MutationObserver(turn).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['dir'] })
}
/** In the page: [place in the tree, left, right, name] of each visible box; drawings and left-to-right islands count as one. */
function boxesOnPage() {
  const list = []
  const walk = (el, key) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect()
    if (s.display === 'none' || s.visibility === 'hidden') return
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 5).join('.') : ''
    if (r.width && r.height) list.push([key, Math.round(r.left), Math.round(r.right), `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`])
    if (el.tagName === 'svg' || el.getAttribute('dir') === 'ltr') return
    ;[...el.children].forEach((c, i) => walk(c, `${key}/${i}`))
  }
  walk(document.body, '')
  return { vw: document.documentElement.clientWidth, list }
}
/** The outermost boxes that do not sit where the mirror image has them, 3px allowed. */
function unmirrored(ltr, rtl) {
  const now = new Map(rtl.list.map(([key, ...box]) => [key, box]))
  const off = [], held = []
  let compared = 0
  for (const [key, left, right, name] of ltr?.list ?? []) {
    const got = now.get(key)
    if (!got || held.some(k => key.startsWith(`${k}/`))) continue
    compared++
    const want = [ltr.vw - right, ltr.vw - left]
    if (Math.abs(got[0] - want[0]) <= 3 && Math.abs(got[1] - want[1]) <= 3) continue
    held.push(key)
    off.push(`${name} (${got[0]}→${got[1]}, not ${want[0]}→${want[1]})`)
  }
  return { compared, off: off.slice(0, 60) }
}

const unprefixed = (app, p) => (p.startsWith(`/${app}/`) ? p.slice(app.length + 1) : p)
function linkDetail(app, href) {
  const p = unprefixed(app, href.replace(/[?#].*$/, ''))
  let m
  if (app === 'admin') return (m = p.match(new RegExp(`^/(${ENTITIES})/(${UUID})(?:/view)?$`))) ? [m[1], DETAIL.admin[m[1]]({ id: m[2] })] : null
  if ((m = p.match(/^\/products\/([^/]+)$/))) return detailOf(app).products && ['products', `/products/${m[1]}`]
  if ((m = p.match(/^\/account\/orders\/([^/]+)$/))) return detailOf(app).orders && ['orders', `/account/orders/${m[1]}`]
  return null
}
function rowsOf(v, depth = 0) {
  if (Array.isArray(v)) return v.filter(r => r && typeof r === 'object' && ['string', 'number'].includes(typeof r.id))
  if (!v || typeof v !== 'object' || depth > 2) return []
  for (const x of Object.values(v)) { const r = rowsOf(x, depth + 1); if (r.length) return r }
  return []
}

export async function cmdShots(a) {
  const o = { widths: '375,360,412,768', dest: `x-${Date.now()}` }
  for (let i = 0; i < a.length; i++) {
    const k = a[i].replace(/^--/, '')
    if (['full', 'no-full', 'fresh-login', 'guest', 'deployed-api', 'tour', 'abroad', 'mirrored', 'audit', 'no-pictures'].includes(k)) o[k] = true
    else o[k] = a[++i]
  }
  const app = o.app
  const hosts = o.abroad ? hostsOf(ABROAD) : HOSTS
  if (!hosts[app]) die(`--app is one of: ${Object.keys(hosts).join(', ')}`)
  if (o.abroad && o.base) die("--abroad shoots the deployed German store; a preview runs on the Indian one's settings")
  if (!o.paths && !o.steps) die('--paths /a,/b (or --steps <file>) is needed')
  const widths = o.widths.split(',').map(Number)
  const paths = (o.paths ?? '').split(',').filter(Boolean).map(p => (p.startsWith('/') ? p : `/${p}`))
  const walks = o.steps ? walksOf(Buffer.from(o.steps, 'base64').toString()) : []
  const email = (o.as || RUNNER).toLowerCase()
  // The storefront's pages are public: a shopper signs in only when --as names one.
  if (app === 'storefront' && !o.as) o.guest = true
  let base = `https://${hosts[app]}.${ROOT_DOMAIN}`
  const routes = {}
  // The app that serves these pages: the portal's are the controller's.
  const served = app === 'portal' ? 'controller' : app
  if (app === 'portal' && !o.base) routes[`${HOSTS.portal}.${ROOT_DOMAIN}`] = deployedController()
  if (o.base?.startsWith('preview:')) {
    const pv = readJson(`${ROOT}/previews/${slugOf(checkBranch(o.base.slice(8)))}-${served}.json`)
    const tomb = tombOf(previewFile(checkBranch(o.base.slice(8)), served))
    if (!pv || !previewAlive(pv)) die(`no preview of ${o.base.slice(8)} for ${app}${fs.existsSync(tomb) ? `: it was ${fs.readFileSync(tomb, 'utf8')}` : ''}; start one with preview <branch> --app ${served}`, 1)
    routes[`${HOSTS[app]}.${ROOT_DOMAIN}`] = pv.port
    touchPreview(pv)
  } else if (o.base) base = o.base.replace(/\/$/, '')
  const dir = `${ROOT}/shots/${o.dest.replace(/[^A-Za-z0-9._-]/g, '')}`
  fs.mkdirSync(dir, { recursive: true })
  // Pictures of a preview start in less room: beside a controller preview 1.2 GB are left, and a queue would outlast its
  // idle time. The browser takes about 0.8 GB.
  const freeSlot = await slot(`${app} ${(o.paths ?? walks.map(x => x.name).join(',')).slice(0, 60)}`, 'shots', o.base?.startsWith('preview:') ? { gb: 1.1, why: '' } : undefined)
  if (o['deployed-api'] && !Object.keys(routes).length) die('--deployed-api goes with --base preview:<branch>')
  // The business app's own API is only /api/health and /ready: its sign-in and data calls are served by the store's
  // other services, which a preview doesn't run.
  if (app === 'business' && Object.keys(routes).length) o['deployed-api'] = true
  const edge = await startEdge({ routes, member: email, abroad: o.abroad, deployedApi: !!o['deployed-api'], onUse: h => { const pv = o.base && routes[h] && readJson(`${ROOT}/previews/${slugOf(o.base.slice(8))}-${served}.json`); if (pv) touchPreview(pv) } })
  const pw = await playwright()
  // One browser per device, launched with its user agent: the context's override doesn't reach requests that outlive a
  // page (the support chat's leaving beats), and the store revokes a session seen from two devices (23 Dec, /support).
  let browser = null, browserUa = null
  const browserFor = async w => {
    if (browserUa === UA(w)) return browser
    await browser?.close().catch(() => {})
    browserUa = UA(w)
    return (browser = await pw.chromium.launch({ channel: 'chrome', args: [`--host-resolver-rules=MAP *${SLUG}*.${ROOT_DOMAIN} 127.0.0.1:${edge.port}`, '--ignore-certificate-errors', `--user-agent=${browserUa}`] }))
  }
  const device = w => {
    const d = DEVICE[w] ?? { width: w, height: Math.round(w * 2.16), dpr: 2 }
    return { ignoreHTTPSErrors: true, viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, userAgent: UA(w) }
  }
  // The store drops a session used from another browser or platform than it signed in on: sign in as the shots' own
  // device, one session per user agent (phone, tablet).
  const stateFor = w => `${SECRET}/state-${app}-${new URL(base).host}-${email.replace(/[^A-Za-z0-9]/g, '_')}-${w < 600 ? 'phone' : 'tablet'}.json`
  const fresh = new Set()
  const results = []
  const links = {} // path → the app's own links on it, for detail pages' ids
  const details = {}, reading = [] // entity → its detail pages; the JSON bodies still being read
  const addDetail = (e, p) => { if (p && (details[e] ??= new Set()).size < 5) details[e].add(p) }
  const watchJson = page => page.on('response', r => {
    const m = new URL(r.url()).pathname.match(LIST_API), make = m && detailOf(app)[m[1]]
    if (!make || r.request().method() !== 'GET' || !/json/.test(r.headers()['content-type'] || '')) return
    reading.push(r.json().then(b => { for (const row of rowsOf(b)) addDetail(m[1], make(row)) }, () => {}))
  })
  try {
    const signedIn = async w => {
      if (!SIGN_IN[app] || o.guest) return undefined
      const stateKey = stateFor(w)
      if ((!o['fresh-login'] || fresh.has(stateKey)) && fs.existsSync(stateKey) && !bindDue(stateKey)) return stateKey
      log(`… signing in to ${app} as ${email} (${w < 600 ? 'phone' : 'tablet'})`)
      const ctx = await (await browserFor(w)).newContext(device(w))
      // No authenticator here: a passkey prompt is refused at once, as when a person cancels it.
      await ctx.addInitScript(() => { if (navigator.credentials) navigator.credentials.get = () => Promise.reject(new DOMException('The operation was cancelled.', 'NotAllowedError')) })
      const page = await ctx.newPage()
      // A preview's own login can fail (Turbopack's admin auth routes, webpack's memory), so sign in on the deployed
      // store, same host and database, and shoot the preview with that session. The controller's deployed login wants a
      // certificate a preview (development) does not, so it signs in on its preview, as the portal does.
      const host = `${hosts[app]}.${ROOT_DOMAIN}`
      const pvPort = served === 'controller' ? undefined : routes[host]
      if (pvPort) delete routes[host]
      try { await SIGN_IN[app](page, base, email) } catch (e) {
        // Kept on the box: the page may show a second-factor secret.
        const shot = `${ROOT}/logs/signin-${app}-${Date.now()}.png`
        await page.screenshot({ path: shot }).catch(() => {})
        const text = (await page.locator('body').innerText().catch(() => '')).replace(/\b[A-Z2-7]{16,}\b/g, '<secret>').replace(/\s+/g, ' ').slice(0, 600)
        log(`sign-in failed at ${page.url()}: ${text}\n(screenshot on the box: ${shot})`)
        throw e
      } finally { if (pvPort) routes[host] = pvPort }
      await ctx.storageState({ path: stateKey })
      fs.chmodSync(stateKey, 0o600)
      fresh.add(stateKey)
      await ctx.close()
      return stateKey
    }
    for (const w of widths) {
      const state = await signedIn(w)
      const ctx = await (await browserFor(w)).newContext({ ...device(w), storageState: state, bypassCSP: !!o.css })
      if (o.css) await ctx.addInitScript(dress, Buffer.from(o.css, 'base64').toString())
      // The admin's first-visit tour covers half a phone page: told not to start (in this browser only), unless --tour.
      if (!o.tour) await ctx.route(/\/api\/admin\/tours(\?|$)/, r => r.request().method() === 'GET'
        ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ progress: {}, autoStart: false }) }) : r.continue())
      const straight = await ctx.newPage()
      const turned = o.mirrored ? await ctx.newPage() : null
      await turned?.addInitScript(turnAround)
      watchJson(straight)
      // The page's own console errors and uncaught errors, per shot: a dev overlay's "Issue" badge says only that one exists.
      let errors = []
      for (const page of [straight, turned].filter(Boolean)) page.on('console', async m => {
        const list = errors, at = m.location()?.url ? ` (${m.location().url.replace(base, '')})` : ''
        if (m.type() !== 'error' || list.length >= 20) return
        list.push(`${await consoleText(m)}${at}`.slice(0, 4000))
      }).on('pageerror', e => { if (errors.length < 20) errors.push(`uncaught: ${String(e.stack || e.message || e)}`.slice(0, 4000)) })
      let asRead = null
      for (const { p, rtl, walk } of [...paths.flatMap(p => (turned ? [{ p }, { p, rtl: true }] : [{ p }])), ...walks.map(walk => ({ p: walk.path, walk }))]) {
        const page = rtl ? turned : straight
        errors = []
        const name = `${app}${p === '/' ? '_home' : p.replace(/[^A-Za-z0-9]+/g, '_').replace(/_$/, '')}-${w}${rtl ? '-rtl' : ''}.png`
        const t = Date.now()
        let res = null
        try {
          res = await page.goto(base + p, { waitUntil: 'load', timeout: o.base?.startsWith('preview:') ? 240000 : 90000 })
          if (SIGN_IN[app] && !o.guest && LOGIN_PATH[app].test(new URL(page.url()).pathname) && !LOGIN_PATH[app].test(p)) {
            log('… the saved session is gone; signing in again')
            fs.rmSync(stateFor(w), { force: true })
            fresh.delete(stateFor(w))
            await ctx.addCookies(JSON.parse(fs.readFileSync(await signedIn(w), 'utf8')).cookies)
            res = await page.goto(base + p, { waitUntil: 'load', timeout: 90000 })
          }
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
          if (walk) {
            await sleep(Number(o.wait || 400))
            const list = errors
            const done = await walkPage(page, walk, { file: s => name.replace(`-${w}.png`, `__${s}-${w}.png`), dir, width: w, status: res?.status() ?? null, errors: () => list, audit: !!o.audit, pictures: !o['no-pictures'] })
            results.push(...done)
            for (const r of done) log(`${String(r.status).padEnd(4)} ${r.file.padEnd(60)} open: ${r.layers.join(' + ') || '-'}${r.layers.length > 1 ? '  MORE THAN ONE' : ''}${r.overflowX || r.wide.length ? `  too wide: ${r.overflowX ?? r.wide[0]}` : ''}${r.error ? `  ERR ${r.error}` : ''}`)
            continue
          }
          const info = await page.evaluate(async () => {
            // Lazy sections load as they scroll into view; then back to the top.
            const step = innerHeight * 0.8
            for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 40000); y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)) }
            scrollTo(0, 0)
            const vw = document.documentElement.clientWidth
            // Pages that scroll inside an element (the admin's <main>) are unclipped so a full-page shot has all of it.
            let unclipped = false
            if (document.documentElement.scrollHeight <= innerHeight + 2) {
              // Only what is on screen: a closed drawer (the admin's phone menu, off to the left) would land on top of the page.
              const inner = [...document.querySelectorAll('body *')].filter(el => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 20 && el.clientHeight > innerHeight * 0.4 && r.right > 1 && r.left < innerWidth - 1 && s.visibility !== 'hidden' })
              for (const el of inner) {
                for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
                  Object.assign(n.style, { overflow: 'visible', height: 'auto', maxHeight: 'none' })
                  // A fixed shell (the admin's, fixed inset-0) adds nothing to the page's height: back into the flow.
                  if (getComputedStyle(n).position === 'fixed') Object.assign(n.style, { position: 'relative', inset: 'auto' })
                }
                unclipped = true
              }
              if (unclipped) Object.assign(document.documentElement.style, { height: 'auto', overflow: 'visible' })
            }
            // What sticks out past the viewport, after the unclip (so what only <main> held in shows too): the cause of a
            // sideways scroll. Outermost offenders only, each with a short path. A scroller clips only what is laid out
            // inside it: an absolute element placed against a box further out (an sr-only label in a scrolling table)
            // escapes it, and a layer fixed to the screen (a closed drawer) adds nothing to the page's width.
            const wide = [], listed = new Set()
            const ownsFixed = s => s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none' || /paint|layout|strict|content/.test(s.contain) || /transform|perspective|filter/.test(s.willChange)
            const held = el => {
              let pos = getComputedStyle(el).position
              for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
                const s = getComputedStyle(n)
                if (listed.has(n)) return true
                if (pos === 'absolute' ? s.position === 'static' && !ownsFixed(s) : pos === 'fixed' && !ownsFixed(s)) continue
                if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) return true
                pos = s.position
              }
              return pos === 'fixed'
            }
            const name = el => { const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 4).join('.') : ''; return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}` }
            for (const el of document.documentElement.scrollWidth > vw ? document.querySelectorAll('body *') : []) {
              const r = el.getBoundingClientRect()
              if ((!r.width && !r.height) || !(r.right > vw + 1 || r.left < -1) || held(el)) continue
              const up = []
              for (let n = el.parentElement; n && n !== document.body && up.length < 2; n = n.parentElement) up.unshift(name(n))
              wide.push(`${[...up, name(el)].join(' > ')} (${Math.round(r.left)}→${Math.round(r.right)})`)
              listed.add(el)
              if (wide.length >= 12) break
            }
            const own = [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => h.startsWith(`${location.origin}/`)).map(h => { const u = new URL(h); return u.pathname + u.search })
            return { scrollWidth: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, vw, wide, unclipped, title: document.title, links: [...new Set(own)].slice(0, 400) }
          })
          await sleep(Number(o.wait || 400))
          const audit = o.audit && !rtl ? await page.evaluate(phoneFacts) : null
          if (!o['no-pictures']) await page.screenshot({ path: `${dir}/${name}`, fullPage: !o['no-full'], timeout: 120000 })
          const r = { file: name, path: p, width: w, status: res?.status() ?? null, url: page.url(), ms: Date.now() - t, overflowX: info.scrollWidth > info.vw ? `${info.scrollWidth} > ${info.vw}` : null, wide: info.wide, unclipped: info.unclipped, height: info.height, ...(audit ? { audit } : {}), ...(errors.length ? { console: errors } : {}) }
          if (turned) {
            const boxes = await page.evaluate(boxesOnPage)
            if (!rtl) asRead = boxes
            else {
              Object.assign(r, { rtl: true, mirror: unmirrored(asRead, boxes) })
              log(`     mirrored: ${r.mirror.compared - r.mirror.off.length} of ${r.mirror.compared}${r.mirror.off.length ? `; not: ${r.mirror.off.slice(0, 4).join(', ')}` : ''}`)
            }
          }
          results.push(r)
          for (const l of info.links) { (links[p] ??= new Set()).add(l); const d = linkDetail(app, l); if (d) addDetail(...d) }
          log(`${String(r.status).padEnd(4)} ${name.padEnd(46)} ${mins(r.ms).padStart(6)}${r.overflowX ? `  overflow-x ${r.overflowX}: ${info.wide.slice(0, 3).join(', ')}` : ''}${r.url !== base + p ? `  → ${r.url}` : ''}${errors.length ? `  ${errors.length} console error${errors.length > 1 ? 's' : ''}` : ''}`)
        } catch (e) {
          results.push({ file: null, path: p, width: w, error: String(e.message || e).split('\n')[0], ...(errors.length ? { console: errors } : {}) })
          log(`ERR  ${name}: ${String(e.message || e).split('\n')[0]}`)
        }
      }
      await ctx.close()
    }
  } finally {
    await browser?.close().catch(() => {})
    edge.close()
    freeSlot()
    await Promise.allSettled(reading)
    const found = Object.fromEntries(Object.entries(details).map(([e, s]) => [e, [...s]]))
    const listPath = new RegExp(`^/(${ENTITIES}|catalog|account)\\b`)
    const lists = paths.some(p => listPath.test(unprefixed(app, p)) && !linkDetail(app, p))
    if (Object.keys(found).length) log(`detail pages: ${Object.entries(found).map(([e, p]) => `${e} ${p.length}`).join(', ')} (shots.json "details"; next: --paths-from <this --out>#<entity>)`)
    else if (lists) log('detail pages: none on these pages (an admin list shows its links at 1280, on its ?tab=list)')
    writeJson(`${dir}/shots.json`, { app, base, as: SIGN_IN[app] && !o.guest ? email : undefined, at: new Date().toISOString(), results, details: found, links: Object.fromEntries(Object.entries(links).map(([k, v]) => [k, [...v].sort()])) })
    const pv = o.base?.startsWith('preview:') && readJson(`${ROOT}/previews/${slugOf(o.base.slice(8))}-${app}.json`)
    if (pv && !previewAlive(pv)) log(`the preview of ${pv.branch} stopped during the shots${previewDied(pv)}; start it again`)
  }
  return results.some(r => r.error) ? 1 : 0
}
