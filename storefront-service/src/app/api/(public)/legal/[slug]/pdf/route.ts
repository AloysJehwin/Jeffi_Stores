import { NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { isLocale } from '@jeffi/i18n'
import { getStoreLegalContext, policyPdfName, storeSealForPdf } from '@/lib/legals/store-policies'
import { shopperPolicyBySlug } from '@/lib/i18n/content/site-content'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { generatePolicyPDF } from '@/lib/documents/policy-pdf'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// The app opens this in the phone's browser, which has no language cookie, so it names its language in ?locale=.
async function readerLocale(asked: string | null): Promise<string | null> {
  const enabled: readonly string[] = await getStoreLocales().then(l => l.enabled, () => [])
  if (isLocale(asked) && enabled.includes(asked)) return asked
  return getLocale().catch(() => null)
}

async function get(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const asked = new URL(request.url).searchParams.get('locale')
  // The policy text in that language too, as /api/legal/[slug] serves it.
  const policy = await shopperPolicyBySlug(slug, asked)
  if (!policy) {
    const t = await getTranslations('common')
    return new NextResponse(t('apiErrors.notFound'), { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }

  try {
    const ctx = await getStoreLegalContext()
    const seal = await storeSealForPdf(ctx)
    // The PDF's own words follow the reader's language, like the page it is opened from.
    const locale = await readerLocale(asked)
    const pdf = await generatePolicyPDF(policy, seal === undefined ? undefined : { seal }, locale)
    const fileName = policyPdfName(ctx.slug, policy.slug)
    return new NextResponse(pdf as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Content-Length': String(pdf.length),
        'Cache-Control': 'public, max-age=3600',
      },
    })
  } catch (err) {
    return NextResponse.json({ error: 'Failed to generate PDF' }, { status: 500 })
  }
}

export const GET = withApiErrors(get)
