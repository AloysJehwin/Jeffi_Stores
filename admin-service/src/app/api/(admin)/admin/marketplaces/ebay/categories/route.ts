import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { ebayKitAdapter } from '@/lib/marketplace/ebay/kit'
import { parseSites, siteById } from '@/lib/marketplace/ebay/config'
import { categoriesToConfirm, confirmCategory, suggestFor } from '@/lib/marketplace/ebay/categories'

export const dynamic = 'force-dynamic'

// eBay's category for each store category and site: GET lists them (with ?site=&q=, eBay's suggestions), POST keeps
// staff's choice.

async function app() {
  const creds = await resolveMarketplaceCreds('ebay').catch(() => null)
  return creds ? { creds, adapter: ebayKitAdapter(creds) } : null
}

const failed = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : 'eBay could not be reached.' }, { status: 502 })

export async function GET(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ebay:read'), 'ebay:read', 'eBay')
  if (admin instanceof NextResponse) return admin
  const a = await app()
  if (!a) return NextResponse.json({ error: 'Connect eBay first.' }, { status: 409 })
  const site = request.nextUrl.searchParams.get('site')
  const q = request.nextUrl.searchParams.get('q')?.trim()
  try {
    if (site && q) {
      if (!siteById(site)) return NextResponse.json({ error: 'Unknown eBay site.' }, { status: 400 })
      return NextResponse.json({ suggestions: await suggestFor(a.adapter.appClient, site, q.slice(0, 200)) })
    }
    return NextResponse.json({ rows: await categoriesToConfirm(parseSites(a.creds.fields.sites)) })
  } catch (e) {
    return failed(e)
  }
}

const Body = z.object({
  categoryId: z.string().uuid().nullable(),
  site: z.string().refine(s => !!siteById(s)),
  ebayCategoryId: z.string().regex(/^\d{1,12}$/),
  ebayCategoryName: z.string().max(200).nullable().default(null),
  condition: z.string().regex(/^[A-Z_]{2,40}$/).nullable().optional(),
})

export async function POST(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'ebay:write'), 'ebay:write', 'eBay')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose one of eBay\'s categories.' }, { status: 400 })
  const a = await app()
  if (!a) return NextResponse.json({ error: 'Connect eBay first.' }, { status: 409 })
  try {
    return NextResponse.json({ choice: await confirmCategory(a.adapter.appClient, parsed.data) })
  } catch (e) {
    return failed(e)
  }
}
