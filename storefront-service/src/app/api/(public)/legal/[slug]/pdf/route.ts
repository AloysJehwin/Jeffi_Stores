import { NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { getStorePolicyBySlug, getStoreLegalContext, policyPdfName, storeSealForPdf } from '@/lib/legals/store-policies'
import { generatePolicyPDF } from '@/lib/documents/policy-pdf'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

async function get(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const policy = await getStorePolicyBySlug(slug)
  if (!policy) {
    const t = await getTranslations('common')
    return new NextResponse(t('apiErrors.notFound'), { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }

  try {
    const ctx = await getStoreLegalContext()
    const seal = await storeSealForPdf(ctx)
    // The PDF's own words follow the reader's language, like the page it is opened from.
    const locale = await getLocale().catch(() => null)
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
