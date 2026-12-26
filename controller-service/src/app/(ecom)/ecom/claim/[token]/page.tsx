import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { peekClaim, redeemClaim, type ClaimPeek } from '@controller/lib/outreach/claim'

export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.ecom')
  return { title: t('claim.title'), robots: { index: false, follow: false }, referrer: 'no-referrer' }
}

// The claim link sent with an outreach Showcase. Signed out: the site's name and a way into the email sign-in, which
// comes back here. Signed in: the site becomes the owner's and they go to it on the dashboard. The owner cookie is
// SameSite=strict, so arriving from a messaging app reads as signed out until the sign-in page sends them back.

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="relative isolate overflow-hidden">
      <div aria-hidden className="ecom-float-slow org-sand absolute -top-24 -end-24 -z-10 h-72 w-72 rounded-[58%_42%_52%_48%/46%_56%_44%_54%]" />
      <div aria-hidden className="ecom-float absolute bottom-12 -start-10 -z-10 h-28 w-28 rounded-full border-2 border-[var(--org-gold)]" />
      <div className="mx-auto flex min-h-[70vh] w-full max-w-md min-w-0 flex-col justify-center px-4 py-12">
        <h1 className="font-display text-3xl font-black text-foreground break-words sm:text-4xl">{title}</h1>
        <div aria-hidden className="ecom-zari mt-4" />
        <div className="mt-4 min-w-0 space-y-5 break-words text-foreground-secondary">{children}</div>
      </div>
    </div>
  )
}

const signInHref = (token: string) => `/signin?next=${encodeURIComponent(`/claim/${token}`)}`
const button = 'ecom-accent-bg ecom-sheen inline-flex w-full items-center justify-center rounded-full px-6 py-3 max-md:min-h-control max-md:py-1.5 font-display font-bold text-white'

export default async function ClaimPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const t = await getTranslations('controller.ecom')
  const h = await headers()
  const owner = await resolveOwnerSession((await cookies()).get(OWNER_COOKIE)?.value, {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  }).catch(() => null)

  if (owner) {
    const r = await redeemClaim(token, owner.id).catch(() => null)
    if (r?.ok) redirect(`/dashboard/showcase/${r.siteId}`)
    return (
      <Card title={t('claim.failedTitle')}>
        {/* i18n-keys: controller.ecom.claim.errors.* */}
        <p>{r ? t(`claim.errors.${r.code}`) : t('claim.tryAgain')}</p>
        <Link href="/dashboard" className="inline-flex min-h-11 items-center font-semibold text-foreground underline underline-offset-2">
          {t('claim.toDashboard')}
        </Link>
      </Card>
    )
  }

  const peek: ClaimPeek = await peekClaim(token).catch(() => ({ state: 'invalid' as const }))
  if (peek.state === 'valid')
    return (
      <Card title={t('claim.title')}>
        <p>
          {t.rich('claim.ready', {
            site: peek.siteName || t('claim.yourSite'),
            strong: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
          })}
        </p>
        <Link href={signInHref(token)} className={button}>
          {t('claim.signInOrCreate')}
        </Link>
      </Card>
    )
  if (peek.state === 'claimed')
    return (
      <Card title={t('claim.claimedTitle')}>
        <p>{t('claim.claimedBody', { reason: t('claim.errors.used') })}</p>
        <Link href={signInHref(token)} className={button}>
          {t('claim.signIn')}
        </Link>
      </Card>
    )
  return (
    <Card title={peek.state === 'expired' ? t('claim.expiredTitle') : t('claim.invalidTitle')}>
      <p>{peek.state === 'expired' ? t('claim.errors.expired') : t('claim.errors.invalid')}</p>
    </Card>
  )
}
