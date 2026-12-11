import { NextResponse, type NextRequest } from 'next/server'
import { homeSections, toHomeModelJson } from '@/lib/catalog/homepage-model'
import { rowAudience, rowPage } from '@/lib/catalog/homepage-sections'
import { themeCssVars } from '@jeffi/site-blocks'
import { getPublishedTheme } from '@/lib/site/store'

// The storefront home as JSON for the mobile app. `?surface=app` serves the app's own layout
// (Settings → Homepage → App); anything else, including no parameter, is the website's.
// `?page=products|category|brand` serves the sections that go between the products on a listing.
// `?audience=business` asks for the business homepage; `audience` in the body says which was served.
// Loading in parts: `?lazy=N` fills only the first N sections and lists the rest in `pending`; `?ids=a,b` then serves
// just those sections, each with its data. Without either, every section comes filled (older app builds).
// Nothing here is per user (business sections load theirs from /api/business/home), so it stays public.
export async function OPTIONS() {
  return new NextResponse(null, { status: 204 })
}

const MAX_IDS = 50

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const requested = params.get('surface')
  const surface = requested === 'app' ? 'app' : 'web'
  const page = rowPage({ page: params.get('page') })
  const audience = rowAudience({ audience: params.get('audience') })
  const headers = { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600' }
  // No parameter at all is an app build from before per-surface layouts (see LEGACY_APP_HIDDEN_TYPES).
  const home = await homeSections({ surface, page, audience, legacyClient: requested === null })

  const ids = params.get('ids')
  if (ids !== null) {
    const wanted = new Set(ids.split(',').slice(0, MAX_IDS))
    const sections = home.sections.filter(s => wanted.has(s.id))
    return NextResponse.json(toHomeModelJson({ audience: home.audience, sections, data: await home.load(sections) }), { headers })
  }

  const lazy = params.get('lazy')
  const eager = lazy === null ? home.sections.length : Math.max(0, Math.floor(Number(lazy)) || 0)
  const filled = home.sections.slice(0, eager)
  const model = toHomeModelJson({ audience: home.audience, sections: home.sections, data: await home.load(filled) })
  const pending = lazy === null ? undefined : home.sections.slice(eager).map(s => s.id)
  // Site Builder's theme as the app applies it (colour channels and corner radius); null keeps the built-in look.
  const theme = (audience === 'business' ? await getPublishedTheme('business').catch(() => null) : null) ?? (await getPublishedTheme('store').catch(() => null))
  const vars = theme ? Object.fromEntries(Object.entries(themeCssVars(theme)).filter(([k]) => k.startsWith('--c-') || k.startsWith('--radius-'))) : null
  return NextResponse.json({ ...model, ...(pending ? { pending } : {}), theme: vars ? { vars } : null }, { headers })
}
