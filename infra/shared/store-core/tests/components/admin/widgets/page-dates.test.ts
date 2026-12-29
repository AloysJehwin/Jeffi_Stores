// @vitest-environment node
//
// A changed card (one turned into a catalogue figure) follows its page: the area's `period`, else the URL's ?from&to,
// else the last 30 days. A page that keeps its dates elsewhere (state, a default the URL leaves out, its data) hands them
// to every card area it draws, and a list its filters too (`filters`, or by name `unfiltered`).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The repo root is process.cwd(), as in the other tests that read source files. Files are read as text, never imported.
const ROOT = process.cwd()
const A = 'admin-service/src/app/(admin)/admin/'
const C = 'infra/shared/store-core/src/components/admin/'
const ROOTS = ['admin-service/src', 'business-service/src', 'infra/shared/store-core/src/components']
const MACHINERY = `${C}widgets/`

type Need = 'period' | 'filters' | 'unfiltered'
const NEEDS: Need[] = ['period', 'filters', 'unfiltered']

/** Card areas whose page keeps its dates (or, on a list, its filters) where the area can't see them. */
const WIRED: Record<string, { why: string; needs: Need[] }> = {
  [`${A}dashboard/_components/AnalyticsDashboardClient.tsx`]: { why: 'the range (today … year) is state, windowed as the server does', needs: ['period'] },
  [`${A}dashboard/_components/GrowthInsights.tsx`]: { why: "the dashboard's range", needs: ['period'] },
  [`${A}dashboard/_components/ProductInsights.tsx`]: { why: "the dashboard's range", needs: ['period'] },
  [`${A}google-ads/_components/ReportViews.tsx`]: { why: "GoogleAdsClient's range is state", needs: ['period'] },
  [`${A}google-ads/_components/ConversionsView.tsx`]: { why: "GoogleAdsClient's range is state", needs: ['period'] },
  [`${A}meta-ads/_components/MetaAdsConsole.tsx`]: { why: 'its range is state; the send counts are the last 30 days', needs: ['period'] },
  [`${A}amazon-ads/_components/AmazonAdsConsole.tsx`]: { why: 'its range is state', needs: ['period'] },
  [`${A}merchant/_components/ReportTabs.tsx`]: { why: "MerchantConsole's range is state", needs: ['period'] },
  [`${A}crm/CrmBoard.tsx`]: { why: 'its period is state', needs: ['period'] },
  [`${A}crm/_board/KpiBand.tsx`]: { why: "the CRM board's period", needs: ['period'] },
  [`${A}crm/_board/ActNow.tsx`]: { why: "the CRM board's period", needs: ['period'] },
  [`${A}tasks/_components/dashboard/DashboardClient.tsx`]: { why: 'its days are a saved setting', needs: ['period'] },
  [`${A}products/[id]/analytics/_components/AnalyticsKpis.tsx`]: { why: "the product page's DaysBar days", needs: ['period'] },
  [`${A}products/[id]/analytics/_components/TrafficCard.tsx`]: { why: "the product page's DaysBar days", needs: ['period'] },
  [`${A}orders/_components/overview-shared.tsx`]: { why: 'a local period, or a default the URL leaves out; a list overview its filters', needs: ['period', 'filters'] },
  [`${A}financial/_components/CashflowTab.tsx`]: { why: 'the financial year by default, not in the URL', needs: ['period'] },
  [`${A}financial/_components/PLTab.tsx`]: { why: "the financial year by default, not in the URL; a month's own days", needs: ['period'] },
  [`${A}gst/page.tsx`]: { why: 'its dates are state, applied by Fetch Report', needs: ['period'] },
  [`${C}social/Insights.tsx`]: { why: 'its days are state', needs: ['period'] },
  [`${C}marketplace/MarketplaceAdsConsole.tsx`]: { why: "its range is state; an import keeps the report's own dates", needs: ['period'] },
  [`${C}marketplace/SettlementsPanel.tsx`]: { why: 'its range is state (90 days)', needs: ['period'] },
  [`${C}kit/list-filters.tsx`]: { why: "every list's cards: the bar's period and the other filters in use", needs: ['period', 'filters'] },
  [`${A}orders/page.tsx`]: { why: "the order list's dates and filters, read on the server", needs: ['period', 'filters'] },
  [`${C}marketplace/MarketplaceReturns.tsx`]: { why: "the open-only view, which the cards can't follow", needs: ['unfiltered'] },
}

/** Dates in state that are not the page's period. */
const NOT_PERIOD: Record<string, string> = {
  [`${A}purchase-orders/_components/PurchaseOrdersTab.tsx`]: "`date` edits a purchase order's expected date; the list's dates are in the URL",
}

const code = (file: string) =>
  readFileSync(join(ROOT, file), 'utf8')
    .replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//g, '$1')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')

/** The opening tag that starts at `i`, past its attribute strings and {expressions}. */
function openingTag(text: string, i: number) {
  let depth = 0
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j]
    if (c === '"' || c === "'" || c === '`') {
      j++
      while (j < text.length && (text[j] !== c || text[j - 1] === '\\')) j++
    } else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && !depth) return text.slice(i, j + 1)
  }
  return text.slice(i)
}

/** The card areas a file draws, as their opening tags. */
const areas = (text: string) => [...text.matchAll(/<(?:WidgetArea|ListCards)(?=[\s/>])/g)].map(m => openingTag(text, m.index))

/** What a tag hands its cards; a spread of listCardProps() carries all of it. */
function hands(text: string, tag: string): Set<Need> {
  const spread = [...text.matchAll(/\bconst (\w+) = listCardProps\(/g)].some(([, name]) => tag.includes(`{...${name}}`))
  return new Set(NEEDS.filter(n => spread || new RegExp(`\\s${n}=`).test(tag)))
}
// A list's filters go as the catalogue's fields or by name.
const meets = (need: Need, got: Set<Need>) => got.has(need) || (need === 'filters' && got.has('unfiltered'))

// Dates, a preset, a range or a day count kept in React state.
const STATE = /\[\s*(\w+)\s*,\s*set\w*\s*\]\s*=\s*useState\b/g
const DATED = /^(?:\w*(?:Range|Period|Days|Preset)|range|period|days|preset|from|to|since|until|date|month)$/
const HELD = /useState\s*<\s*(?:Period|AnalyticsRange)\b|useState\s*\(\s*(?:\(\)\s*=>\s*)?(?:lastDays|presetRange|parsePeriod)\(/
const dated = (text: string) => [...text.matchAll(STATE)].some(([, name]) => DATED.test(name)) || HELD.test(text)

const walk = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))

describe("a changed card follows its page's dates", () => {
  it('in every area of a page that keeps them elsewhere, and on a list its filters too', () => {
    const missed: string[] = []
    for (const [file, { needs }] of Object.entries(WIRED)) {
      expect(existsSync(join(ROOT, file)), file).toBe(true)
      const text = code(file)
      const tags = areas(text)
      expect(tags.length, `${file} draws no card area`).toBeGreaterThan(0)
      for (const tag of tags) {
        const got = hands(text, tag)
        for (const need of needs) if (!meets(need, got)) missed.push(`${file}: ${need} missing in ${tag.split(/\s/, 2).join(' ')}`)
      }
    }
    expect(missed).toEqual([])
  })

  it('wherever a file keeps dates in state', () => {
    const drawn = ROOTS.flatMap(walk)
      .filter(f => f.endsWith('.tsx') && !f.startsWith(MACHINERY))
      .map(file => ({ file, text: code(file) }))
      .filter(({ text }) => areas(text).length)
    expect(drawn.length).toBeGreaterThan(60)
    const missed: string[] = []
    for (const { file, text } of drawn) {
      if (!dated(text) || file in NOT_PERIOD) continue
      for (const tag of areas(text)) if (!hands(text, tag).has('period')) missed.push(`${file}: ${tag.split(/\s/, 2).join(' ')}`)
    }
    // Pass the page's period, or name the file in NOT_PERIOD with the reason its dates are not one.
    expect(missed).toEqual([])
    const stale = Object.keys(NOT_PERIOD).filter(f => !drawn.some(d => d.file === f && dated(d.text)))
    expect(stale).toEqual([])
  })

  it("on the order list's trend, which keeps its own twelve months", () => {
    expect(code(`${A}orders/page.tsx`)).toMatch(/area="orders\.list\.trend"[^>]*\{\.\.\.cards\} period=\{trend\}/)
  })

  it('on the packing slips overview, whose figures follow the slip filters', () => {
    expect(code(`${A}packing-slips/_components/PackingSlipsTabs.tsx`)).toMatch(/const cardFilters = listCardProps\('packing_slips'[\s\S]*cardFilters=\{cardFilters\}/)
  })

  it("on the dashboard's attention area, which the page draws and the client dates", () => {
    const page = code(`${A}dashboard/page.tsx`)
    expect(page).toMatch(/const footerBlock = \(\s*<WidgetArea [^>]*area="dashboard\.attention"/)
    expect(page).toMatch(/footer=\{footerBlock\}/)
    expect(code(`${A}dashboard/_components/AnalyticsDashboardClient.tsx`)).toMatch(/cloneElement\(footer, \{ period: pagePeriod \}\)/)
  })
})
