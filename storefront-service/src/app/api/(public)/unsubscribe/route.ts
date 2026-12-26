import { NextRequest, NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { query, queryOne } from '@/lib/shared/db'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { resolveGoogleTag, gtagBootstrapScript } from '@/lib/analytics/google-tag'
import { consentFromCookieHeader } from '@/lib/client/consent'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { isEuropeanStore } from '@/lib/legals/europe'
import { withApiErrors } from '@storefront/lib/api-messages'

export const dynamic = 'force-dynamic'

// The store's Google tag under the storefront's Consent Mode: this page is on the store host, so the
// visitor's cookie choice applies. A store in Europe adds it only when that choice allows analytics or ads.
async function tagHead(ok: boolean, campaign: string | null, cookie: string | null): Promise<string> {
  const [c, region] = await Promise.all([getSiteControls(), getAppRegion().catch(() => null)])
  const tag = resolveGoogleTag({
    tagId: c.marketing.googleTagId,
    conversionId: c.marketing.googleAdsConversionId,
    conversionLabel: c.marketing.googleAdsConversionLabel,
  })
  if (!tag.tagIds.length) return ''
  if (isEuropeanStore(region?.country)) {
    const choice = consentFromCookieHeader(cookie)
    if (!choice?.analytics && !choice?.ads) return ''
  }
  const event = ok ? `gtag('event','unsubscribe',${JSON.stringify({ campaign: campaign || 'all' }).replace(/</g, '\\u003c')});` : ''
  return `<script>${gtagBootstrapScript(tag, true)}${event}</script><script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tag.tagIds[0])}"></script>`
}

async function unsubscribe(token: string, campaignKind: string | null): Promise<{ ok: boolean; email?: string }> {
  const user = await queryOne<{ id: string; email: string }>(
    `UPDATE users
     SET marketing_opt_out = TRUE, marketing_opt_out_at = NOW()
     WHERE unsubscribe_token = $1
     RETURNING id, email`,
    [token]
  )
  if (!user) return { ok: false }

  if (campaignKind) {
    await query(
      `UPDATE email_campaigns_sent
       SET unsubscribed_at = NOW()
       WHERE user_id = $1 AND campaign_kind = $2 AND unsubscribed_at IS NULL`,
      [user.id, campaignKind]
    ).catch(() => {})
  }

  return { ok: true, email: user.email }
}

// Text nodes only: apostrophes stay as typed.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attr = (s: string) => esc(s).replace(/"/g, '&quot;')

async function get(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token')
  const campaign = req.nextUrl.searchParams.get('campaign')
  const t = await getTranslations('storefront.unsubscribe')

  if (!token) {
    return new NextResponse(esc(t('invalidLink')), { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }

  const result = await unsubscribe(token, campaign)
  const brand = await currentBrandNameAsync()
  const head = await tagHead(result.ok, campaign, req.headers.get('cookie')).catch(() => '')
  const locale = await getLocale().catch(() => 'en')
  const who = result.email ? `<strong>${esc(result.email)}</strong>` : esc(t('you'))
  const html = `
<!DOCTYPE html>
<html lang="${attr(locale)}">
<head>
  <meta charset="utf-8">
  <title>${esc(t('pageTitle', { brand }))}</title>
  ${head}
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 480px; margin: 80px auto; padding: 24px; color: #18181b; text-align: center; }
    h1 { font-size: 24px; margin-bottom: 12px; }
    p { color: #6b7280; line-height: 1.6; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  ${
    result.ok
      ? `<h1>${esc(t('doneTitle'))}</h1>
       <p>${esc(t('doneBody', { who: '{{who}}', brand })).replace('{{who}}', who)}</p>
       <p>${esc(t('transactional'))}</p>
       <p style="margin-top:24px;"><a href="/">${esc(t('returnTo', { brand }))}</a></p>`
      : `<h1>${esc(t('badTitle'))}</h1>
       <p>${esc(t('badBody', { signIn: '{{signIn}}' })).replace('{{signIn}}', `<a href="/account">${esc(t('signIn'))}</a>`)}</p>`
  }
</body>
</html>`

  return new NextResponse(html, {
    status: result.ok ? 200 : 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}

async function post(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token')
  const campaign = req.nextUrl.searchParams.get('campaign')

  if (!token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 400 })
  }
  const result = await unsubscribe(token, campaign)
  return NextResponse.json({ success: result.ok })
}

export const GET = withApiErrors(get)

export const POST = withApiErrors(post)
