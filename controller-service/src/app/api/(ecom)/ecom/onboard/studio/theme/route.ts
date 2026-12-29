import { NextRequest, NextResponse } from 'next/server'
import { themeAvailability } from '@/lib/site/themes/pages'
import { fail, readJson, showcaseElsewhere, studioOwner, studioProductOf, studioView } from '@controller/lib/site-studio/http'
import { applyTheme, openThemeStudio } from '@controller/lib/site-studio/themes'
import { themeAllowed } from '@controller/lib/site-studio/design-payment'
import { PAY_FIRST } from '@controller/lib/site-studio/allowance'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Ready-made themes (lib/site/themes) for the store's studio; a Showcase wears its ready-made designs (studio/showcase). No AI runs here and
// the free generation stays unused, so these work while AI generation is unavailable. A store's theme is paid for in Your
// site first (402, code pay_first: studio/pay), unless an AI design was paid for or it was promised free.
// GET: which styles are ready, with how many pages each brings.
// POST { action: 'open' }: the owner's studio, created on first use (a theme preview needs one).
// POST { action: 'apply', theme: 'minimalist.ocean', replace?: true }: the theme as the whole site; a site already
// there is replaced only with `replace` (else 409, code has_site).
export async function GET(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  return NextResponse.json({ available: themeAvailability(studioProductOf(request)) })
}

export async function POST(request: NextRequest) {
  const owner = await studioOwner(request)
  if (owner instanceof NextResponse) return owner
  if (studioProductOf(request) === 'showcase') return showcaseElsewhere()
  const body = (await readJson(request)) ?? {}
  const opened = await openThemeStudio(owner.id, 'store')
  if (!opened.ok) return fail(opened.error, opened.status, opened.code ? { code: opened.code } : undefined)
  if (body.action === 'open') return NextResponse.json(await studioView(opened.session))
  if (body.action !== 'apply') return fail('Unknown action.')
  if (!(await themeAllowed(owner.id, opened.session))) return fail(PAY_FIRST, 402, { code: 'pay_first' })
  const applied = await applyTheme(opened.session, body.theme, { replace: body.replace === true })
  if (!applied.ok) return fail(applied.error, applied.status, applied.code ? { code: applied.code } : undefined)
  return NextResponse.json(await studioView(applied.session))
}
