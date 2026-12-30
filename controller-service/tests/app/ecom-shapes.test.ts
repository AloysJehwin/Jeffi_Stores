// @vitest-environment node
//
// The owner portal's shapes (infra/docs/ECOM_PORTAL_SHAPES.md): corners from one short list, and in the dashboard and the
// wizard no floating decoration and no small-capital labels. A hit names the file and line.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../src/app/(ecom)/ecom')
// Drawn devices keep their own corners; a store's own design keeps its type.
const ART = new Set(['onboard/_studio/StudioPreview.tsx', 'apps/_demos/MobileAdminDemo.tsx', 'apps/_demos/index.tsx', 'dashboard/messaging/MessagingHero.tsx'])
const STORE_DESIGN = new Set(['onboard/_studio/StylePreview.tsx'])
// On hold for the Showcase design rework (another session): shaped once it has landed.
const ON_HOLD = /^(onboard\/showcase\/|onboard\/_studio\/|dashboard\/showcase\/\[siteId\]\/edit\/)/
const WORK = /^(dashboard|onboard|_compute)\//

function files(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) files(p, out)
    else if (e.name.endsWith('.tsx')) out.push(p)
  }
  return out
}

const all = files(ROOT).map(p => ({ rel: path.relative(ROOT, p).split(path.sep).join('/'), lines: fs.readFileSync(p, 'utf8').split('\n') }))
const hits = (re: RegExp, pick: (rel: string) => boolean) =>
  all.filter(f => pick(f.rel) && !ON_HOLD.test(f.rel)).flatMap(f => f.lines.flatMap((line, i) => (re.test(line) ? [`${f.rel}:${i + 1}`] : [])))

describe('owner portal shapes', () => {
  it('scans the whole portal', () => {
    expect(all.length).toBeGreaterThan(300)
  })

  it('uses no corner off the list', () => {
    expect(hits(/rounded-\[[\d.]+(rem|px)\]|(?<![\w-])rounded-(md|sm)(?![\w-])/, rel => !ART.has(rel))).toEqual([])
  })

  it('keeps the large public corner off the work pages', () => {
    expect(hits(/(?<![\w-])rounded-3xl(?![\w-])/, rel => WORK.test(rel))).toEqual([])
  })

  it('lets nothing float in the dashboard or the wizard', () => {
    expect(hits(/ecom-float/, rel => WORK.test(rel))).toEqual([])
  })

  it('writes labels in sentence case in the dashboard and the wizard', () => {
    const smallCaps = /uppercase[^"'`]*tracking-(wide|wider|widest|\[)|tracking-(wide|wider|widest|\[)[^"'`]*uppercase/
    expect(hits(smallCaps, rel => WORK.test(rel) && !STORE_DESIGN.has(rel))).toEqual([])
  })

  it('keeps the dashboard calm: motion settled and CSS rises off', () => {
    const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
    expect(read('dashboard/ConsoleShell.tsx')).toMatch(/<ConsoleFrame[^>]*\bcalm>[\s\S]*<CalmMotion>/)
    expect(read('_ui/motion.tsx')).toMatch(/<MotionConfig reducedMotion="always">/)
    expect(read('ecom.css')).toMatch(/\.ecom-calm \[class\*="animate-fade-in-up"\] \{ animation-name: none; \}/)
  })
})
