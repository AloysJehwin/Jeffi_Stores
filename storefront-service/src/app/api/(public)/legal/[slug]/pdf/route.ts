import { NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { isLocale } from '@jeffi/i18n'
import { getStoreLegalContext, policyPdfName, storeSealForPdf } from '@/lib/legals/store-policies'
import { shopperPolicyBySlug } from '@/lib/i18n/content/site-content'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { generatePolicyPDF } from '@/lib/documents/policy-pdf'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// Links name the reader's language in ?locale= (the app's browser has no language cookie): one the store offers.
async function namedLocale(asked: string | null): Promise<string | null> {
  const enabled: readonly string[] = await getStoreLocales().then(l => l.enabled, () => [])
  return isLocale(asked) && enabled.includes(asked) ? asked : null
}

async function get(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const named = await namedLocale(new URL(request.url).searchParams.get('locale'))
  // The policy text in that language too, as /api/legal/[slug] serves it.
  const policy = await shopperPolicyBySlug(slug, named)
  if (!policy) {
    const t = await getTranslations('common')
    return new NextResponse(t('apiErrors.notFound'), { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }

  try {
    const ctx = await getStoreLegalContext()
    const seal = await storeSealForPdf(ctx)
    // The PDF's own words follow the reader's language, like the page it is opened from.
    const locale = named ?? (await getLocale().catch(() => null))
    const pdf = await generatePolicyPDF(policy, seal === undefined ? undefined : { seal }, locale)
    const fileName = policyPdfName(ctx.slug, policy.slug)
    return new NextResponse(pdf as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Content-Length': String(pdf.length),
        // A language named in the URL keys the cached copy; without one the answer follows the cookie and headers.
        ...(named ? { 'Cache-Control': 'public, max-age=3600' } : { 'Cache-Control': 'private, max-age=3600', Vary: 'Accept-Language, Cookie' }),
      },
    })
  } catch (err) {
    return NextResponse.json({ error: 'Failed to generate PDF' }, { status: 500 })
  }
}

export const GET = withApiErrors(get)
