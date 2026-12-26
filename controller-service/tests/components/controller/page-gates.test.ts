// @vitest-environment node
//
// Controller pages and their links agree: the area middleware and the sidebar use (pageArea) is the area each page's own
// gate checks. So no link leads to a page the member can't open, and no page opens for a scope that hides its link.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTROLLER_AREAS, ALL_SCOPES, hasControllerScope, pageArea, pageRefusal, scopeFor, type ControllerArea, type ControllerScope } from '@/lib/controller-auth/roles'
import { CONTROLLER_NAV, menuLinks } from '@controller/lib/controller-nav'

const PAGES = path.resolve(__dirname, '../../../src/app/(controller)/controller')

// What a page calls to hold its area. Overview, Audit, Support and Infrastructure keep their own seams (they also name the
// scope the action needs); every other page calls controllerPageArea('<area>').
const MARKERS: Partial<Record<ControllerArea, string[]>> = {
  overview: ['controllerViewer()'],
  audit: ['requestAuditRefusal()'],
  support: ['supportPageGate('],
  infrastructure: ['infrastructurePageActor()', "controllerPageArea('infrastructure')"],
}
const markersFor = (area: ControllerArea) => MARKERS[area] ?? [`controllerPageArea('${area}')`]

function pages(dir = PAGES, out: Array<{ route: string; src: string }> = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) pages(p, out)
    else if (e.name === 'page.tsx') {
      const rel = path.relative(PAGES, path.dirname(p)).split(path.sep).filter(s => s && !/^\(.*\)$/.test(s))
      out.push({ route: '/' + rel.map(s => (s.startsWith('[') ? 'x' : s)).join('/'), src: fs.readFileSync(p, 'utf8') })
    }
  }
  return out
}

const PAGE_LIST = pages()

/** Every row of tabs that leads to more than one page of the menu: its own page first, then the others. */
function tabRows(): string[][] {
  const src = path.resolve(__dirname, '../../../src')
  const out: string[][] = []
  for (const f of fs.readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(f)) continue
    const text = fs.readFileSync(path.join(src, f), 'utf8')
    if (!text.includes('<TabLinks') && !/tabs\.tsx?$/i.test(f)) continue
    const tabs = [...text.matchAll(/\{[^{}\n]*\bid: '[^']+'[^{}\n]*\bhref: '(\/[^'?#]*)/g)].map(m => m[1])
    const row = [...new Set(tabs)].filter(h => CONTROLLER_NAV.some(l => l.href === h))
    if (row.length > 1) out.push(row)
  }
  return out
}
// Members of one scope each, to compare the link (nav filter) with the page gate.
const holder = (scope: ControllerScope) => ({ role: 'viewer', scopes: [scope] })

describe('controller pages and nav share one gate', () => {
  it('finds the pages', () => {
    expect(PAGE_LIST.length).toBeGreaterThan(20)
  })

  it('every page calls the gate of the area its path belongs to (and no other)', () => {
    const wrong: string[] = []
    for (const { route, src } of PAGE_LIST) {
      const area = pageArea(route)
      if (!area) continue // profile, settings, no-access: any active member
      if (!markersFor(area).some(m => src.includes(m))) wrong.push(`${route}: no gate for ${area}`)
      const own = markersFor(area)
      for (const other of CONTROLLER_AREAS) if (other !== area && markersFor(other).some(m => !own.includes(m) && src.includes(m))) wrong.push(`${route}: gates ${other}, not ${area}`)
    }
    expect(wrong).toEqual([])
  })

  it('no page decides on the store-admin role header', () => {
    expect(PAGE_LIST.filter(p => /x-user-role|isPlatformAdmin\(|getAdminSession/.test(p.src)).map(p => p.route)).toEqual([])
  })

  it('every nav link has a page that gates the same area', () => {
    for (const l of CONTROLLER_NAV) {
      const area = pageArea(l.href)
      expect(area, l.href).not.toBeNull()
      const page = PAGE_LIST.find(p => p.route === (l.href === '/' ? '/' : l.href))
      expect(page, `page for ${l.href}`).toBeTruthy()
      expect(markersFor(area!).some(m => page!.src.includes(m)), l.href).toBe(true)
    }
  })

  it('a page that is a tab of another one has no menu entry of its own, but for who cannot open that one', () => {
    const rows = tabRows()
    expect(rows.length).toBeGreaterThan(1)
    for (const [base, ...tabs] of rows) for (const href of tabs) expect([href, CONTROLLER_NAV.find(l => l.href === href)?.tabOf]).toEqual([href, base])
    const all = menuLinks(CONTROLLER_NAV).map(l => l.href)
    expect(all).toContain('/providers')
    expect(all).not.toContain('/providers/numbers')
    expect(all).not.toContain('/team/dev-credentials')
    const developer = menuLinks(CONTROLLER_NAV.filter(l => l.href === '/team/dev-credentials'))
    expect(developer.map(l => l.href)).toEqual(['/team/dev-credentials'])
  })

  it('a link shows exactly when the page opens: <area>:read, or <area>:write, shows it; any other scope hides it', () => {
    for (const l of CONTROLLER_NAV) {
      const area = pageArea(l.href)!
      for (const scope of ALL_SCOPES) {
        const opens = hasControllerScope(holder(scope), scopeFor(area, 'GET'))
        // The layout filters links with pageRefusal; middleware sends the page to no-access by the same call.
        expect(pageRefusal(holder(scope), l.href) === null, `${l.href} with ${scope}`).toBe(opens)
      }
    }
  })

  it('every area with pages has a link, so its read scope unlocks something', () => {
    const linked = new Set(CONTROLLER_NAV.map(l => pageArea(l.href)))
    const withPages = new Set(PAGE_LIST.map(p => pageArea(p.route)).filter(Boolean))
    for (const area of withPages) expect(linked.has(area), `area ${area} has pages but no link`).toBe(true)
  })

  it('no link goes to a page that needs a scope the area does not name', () => {
    // Detail pages sit under their list page's area (tenants/[id] with tenants, billing/[id] with billing, ...).
    for (const { route } of PAGE_LIST) {
      // A sub-page with its own sidebar link (/team/dev-credentials) is its own destination, gated by that link.
      if (CONTROLLER_NAV.some(l => l.href === route)) continue
      const top = '/' + (route.split('/')[1] ?? '')
      const link = CONTROLLER_NAV.find(l => l.href === top)
      if (link && route !== top) expect(pageArea(route), route).toBe(pageArea(link.href))
    }
  })
})
