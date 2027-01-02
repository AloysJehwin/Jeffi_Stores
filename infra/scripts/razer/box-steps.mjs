// shots --steps: a page as somebody leaves it after some taps (a menu, a sheet, a filter), photographed as the screen shows it.
import { phoneFacts } from './box-audit.mjs'
import { die, sleep } from './box-lib.mjs'

const LAYERS = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'
const TAPPED = ['button', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'option', 'checkbox', 'switch', 'radio', 'combobox', 'link']
const SELECTOR = /^(css|text|role|id|xpath|data-testid)=/

/** The file's walks: [{ path, name, do: [step…] }]; a step that is a string is a tap. */
export function walksOf(text) {
  let list
  try { list = JSON.parse(text) } catch (e) { die(`--steps: not JSON (${e.message})`) }
  if (!Array.isArray(list)) die('--steps: a list of { path, name, do } is needed')
  return list.map((w, i) => {
    if (!w?.path || !Array.isArray(w.do)) die(`--steps: entry ${i + 1} needs path and do`)
    const steps = w.do.map(s => (typeof s === 'string' ? { tap: s } : s))
    // Without a picture asked for, one at the end.
    if (!steps.some(s => s.shot)) steps.push({ shot: w.name || `walk${i + 1}` })
    return { path: w.path.startsWith('/') ? w.path : `/${w.path}`, name: w.name || `walk${i + 1}`, steps }
  })
}

/** In the page: the open layers (one inside another counts once) and what stands out of the screen sideways. */
function onScreen(sel) {
  const vw = document.documentElement.clientWidth
  const shown = el => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el)
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && Number(s.opacity) > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < vw
  }
  const open = [...document.querySelectorAll(sel)].filter(el => shown(el) && !el.parentElement?.closest(sel))
  const label = el => (el.getAttribute('aria-label') || document.getElementById(el.getAttribute('aria-labelledby') || '')?.textContent || '').trim().slice(0, 40)
  const out = []
  for (const el of (open.at(-1) ?? document.body).querySelectorAll('*')) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || (r.right <= vw + 1 && r.left >= -1) || r.left >= vw || r.right <= 0) continue
    let held = false
    for (let n = el.parentElement; n && n !== document.body && !held; n = n.parentElement) held = /(hidden|clip|auto|scroll)/.test(getComputedStyle(n).overflowX)
    if (!held) out.push(`${el.tagName.toLowerCase()} "${(el.innerText || '').trim().slice(0, 30)}" (${Math.round(r.left)}→${Math.round(r.right)})`)
    if (out.length >= 6) break
  }
  return { vw, scrollWidth: document.documentElement.scrollWidth, out, layers: open.map(el => `${el.getAttribute('role')}${label(el) ? ` ${label(el)}` : ''}`) }
}

// By selector, else by the name a screen reader says: in the top layer first, exact before partial.
async function find(page, what, ms = 8000) {
  const until = Date.now() + ms
  for (;;) {
    const top = page.locator(LAYERS).locator('visible=true').last()
    for (const root of (await top.count().catch(() => 0)) ? [top, page] : [page]) {
      const tries = SELECTOR.test(what) ? [root.locator(what)] : [true, false].flatMap(exact => TAPPED.map(role => root.getByRole(role, { name: what, exact })))
      for (const t of tries) { const v = t.locator('visible=true').first(); if (await v.count().catch(() => 0)) return v }
    }
    if (Date.now() > until) throw new Error(`nothing to tap called ${what}`)
    await sleep(200)
  }
}

// A finger that stays: Playwright has taps only.
async function hold(page, target, ms = 800) {
  await target.scrollIntoViewIfNeeded({ timeout: 5000 })
  const b = await target.boundingBox()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + Math.min(b.height / 2, 60)) }] })
  await sleep(ms)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

async function step(page, s) {
  if (s.wait) return sleep(s.wait)
  if (s.key) await page.keyboard.press(s.key)
  else if (s.back) await page.goBack({ timeout: 15000 }).catch(() => {})
  else if (s.type != null) await (await find(page, s.into)).fill(String(s.type))
  else if (s.to) await (await find(page, s.to)).scrollIntoViewIfNeeded({ timeout: 5000 })
  else if (s.tap) {
    const t = await find(page, s.tap, s.or || s.maybe ? 1500 : 8000).catch(e => { if (s.or || s.maybe) return null; throw e })
    if (!t && s.or) { for (const other of s.or) await step(page, { tap: other }); return }
    if (!t) return
    await t.tap({ timeout: 6000 }).catch(() => t.click({ timeout: 6000 }))
  }
  else if (s.hold) await hold(page, await find(page, s.hold), s.ms)
  else if (s.typing) {
    // A keyboard the browser here doesn't have: what can be seen gets 300 shorter, the page stays (an iPhone), and a grey field stands where it would be.
    const t = await find(page, s.typing)
    await t.focus({ timeout: 5000 })
    await page.evaluate(() => {
      const vv = window.visualViewport
      Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight - 300 })
      const k = document.body.appendChild(document.createElement('div'))
      k.style.cssText = 'position:fixed;inset:auto 0 0 0;height:300px;background:#9aa0a6;z-index:2147483647;pointer-events:none'
      vv.dispatchEvent(new Event('resize'))
    })
    await sleep(500)
  }
  else throw new Error(`unknown step ${JSON.stringify(s)}`)
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
  await sleep(450) // a sheet's way up
}

/** One walk on an opened page: a shots.json result per picture; a step that fails is photographed as it stands. */
export async function walkPage(page, walk, { file, dir, width, status, errors, audit, pictures }) {
  const results = []
  const shoot = async (label, error) => {
    const seen = await page.evaluate(onScreen, LAYERS)
    const name = file(label.replace(/[^A-Za-z0-9]+/g, '_'))
    if (pictures) await page.screenshot({ path: `${dir}/${name}`, timeout: 60000 })
    results.push({
      file: name, path: `${walk.path} › ${label}`, step: label, width, status, url: page.url(), layers: seen.layers,
      overflowX: seen.scrollWidth > seen.vw ? `${seen.scrollWidth} > ${seen.vw}` : null, wide: seen.out,
      ...(audit ? { audit: await page.evaluate(phoneFacts) } : {}), ...(errors().length ? { console: errors() } : {}), ...(error ? { error } : {}),
    })
  }
  for (const [i, s] of walk.steps.entries()) {
    try { await (s.shot ? shoot(s.shot) : step(page, s)) } catch (e) {
      await shoot(`${walk.name}-stopped`, `step ${i + 1}: ${String(e.message || e).split('\n')[0]}`).catch(() => {})
      break
    }
  }
  return results
}
