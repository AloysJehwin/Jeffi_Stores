import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { aiPricer, aiTranslationAllowed } from '@/lib/i18n/content/admin'
import { GLOSSARY_FILTERS, listGlossary, type GlossaryFilter } from '@/lib/i18n/content/glossary'

export const dynamic = 'force-dynamic'

// The catalog glossary page's terms; edits and approvals go through /api/admin/translations (entity catalog_term).
export async function GET(req: NextRequest) {
  const admin = await requireAdminScope(req, 'products:read')
  if (admin instanceof NextResponse) return admin
  const sp = new URL(req.url).searchParams
  const filter = sp.get('filter')
  const [page, ai, price] = await Promise.all([
    listGlossary({
      q: sp.get('q') ?? '',
      locale: sp.get('locale'),
      filter: GLOSSARY_FILTERS.includes(filter as GlossaryFilter) ? (filter as GlossaryFilter) : 'all',
      page: Number(sp.get('page')) || 1,
    }),
    aiTranslationAllowed(),
    aiPricer(),
  ])
  return NextResponse.json({ ...page, ai, terms: page.terms.map(t => ({ ...t, priceInr: price(t.text.length, 1) })) })
}
