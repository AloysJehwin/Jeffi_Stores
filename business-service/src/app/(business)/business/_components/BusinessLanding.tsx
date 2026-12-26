import Link from 'next/link'
import { cookies } from 'next/headers'
import { useTranslations } from 'next-intl'
import { verifyBusinessToken } from '@/lib/auth/jwt'
import { bp } from '@/lib/shared/business-path'
import BusinessPublicHeader from '@/components/business/PublicHeader'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'

export type BusinessAuthState = 'guest' | 'pending' | 'approved' | 'rejected'

/** The visitor's business session, read from the business_sid cookie. */
export async function getBusinessAuthState(): Promise<BusinessAuthState> {
  const token = (await cookies()).get('business_sid')?.value
  let authState: BusinessAuthState = 'guest'
  if (token) {
    const payload = await verifyBusinessToken(token).catch(() => null)
    if (payload) {
      const status = payload.approvalStatus
      if (status === 'approved') authState = 'approved'
      else if (status === 'pending') authState = 'pending'
      else if (status === 'rejected') authState = 'rejected'
    }
  }
  return authState
}

/** The /business landing, shown while the store has no business homepage. */
export default function BusinessLanding({ host, authState, isIndia = true }: { host: string; authState: BusinessAuthState; isIndia?: boolean }) {
  const t = useTranslations('business.landing')
  // Outside India the same pitch without GST: plain invoices and an optional tax ID.
  const tAbroad = useTranslations('business.abroad.landing')
  return (
    <div className="bg-surface min-h-screen">
      <BusinessPublicHeader authState={authState} />

      <main className="pt-16 lg:pt-20">
        {/* Hero — carousel-card style */}
        <div className="px-3 sm:px-6 md:px-8 pt-3 pb-0 md:pt-6">
          <div
            className="relative rounded-2xl overflow-hidden shadow-2xl min-h-[420px] sm:min-h-[500px] md:min-h-[560px]"
            style={{ background: '#0d0d0d' }}
          >
            {/* Background image — right portion only */}
            <div className="absolute inset-0">
              <img
                src="/images/business-hero.webp"
                alt=""
                className="absolute end-0 top-0 h-full w-[70%] sm:w-[65%] object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-[#0d0d0d] from-35% via-[#0d0d0d]/80 via-60% to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/30" />
              <div className="absolute inset-0 bg-black/55 sm:hidden" />
            </div>

            {/* Text */}
            <div className="relative z-10 flex flex-col justify-start pt-8 sm:pt-14 md:pt-16 px-5 sm:px-12 md:px-16 pb-10 sm:pb-16 max-w-full sm:max-w-[56%] md:max-w-[52%] space-y-4 sm:space-y-5">
              <span className="inline-flex items-center gap-2 self-start bg-accent-500/20 border border-accent-500/40 text-accent-400 text-[11px] font-black uppercase tracking-[0.18em] px-3 py-1.5 rounded-full max-w-full">
                <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                  />
                </svg>
                {t('eyebrow')}
              </span>

              <h1 className="font-black text-white leading-[0.95] tracking-tight text-[clamp(2rem,5vw,4rem)]">
                {t.rich('heroTitle', {
                  br: () => <br />,
                  accent: chunks => <span className="text-accent-400">{chunks}</span>,
                })}
              </h1>

              <p className="text-white/70 text-sm leading-relaxed max-w-sm sm:max-w-xs">
                {isIndia ? t('heroBody') : tAbroad('heroBody')}
              </p>

              <div className="flex flex-col gap-2">
                {[
                  {
                    icon: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z',
                    label: t('bullets.pricing'),
                  },
                  {
                    icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
                    label: isIndia ? t('bullets.invoices') : tAbroad('invoices'),
                  },
                  {
                    icon: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
                    label: t('bullets.rfq'),
                  },
                ].map(item => (
                  <div key={item.label} className="flex items-center gap-2.5">
                    <svg
                      className="w-3.5 h-3.5 text-accent-400 shrink-0"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                    </svg>
                    <span className="text-white/70 text-xs font-semibold">{item.label}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  href={bp('/business/signup', host)}
                  className="inline-flex items-center gap-2 min-h-11 max-md:min-h-control bg-accent-500 hover:bg-accent-400 text-white font-black text-sm px-5 py-2.5 rounded-xl transition-all shadow-lg shadow-accent-500/25"
                >
                  {t('registerBusiness')}
                  <svg className="w-3.5 h-3.5 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
                <Link
                  href={bp('/business/signin', host)}
                  className="inline-flex items-center gap-2 min-h-11 max-md:min-h-control bg-white/10 hover:bg-white/20 text-white font-bold text-sm px-5 py-2.5 max-md:py-1.5 rounded-xl border border-white/15 transition-all"
                >
                  {t('signIn')}
                </Link>
              </div>

              <p className="text-white/60 text-xs">{t('approvalTime')}</p>
            </div>
          </div>
        </div>

        <section id="advantages" className="py-16 sm:py-20 border-b border-border-default">
          <div className="container mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground mb-3">{t('advantages.title')}</h2>
              <p className="text-foreground-secondary">
                {isIndia ? t('advantages.subtitle') : tAbroad('advantagesSubtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                {
                  title: t('bullets.pricing'),
                  body: t('advantages.pricingBody'),
                  icon: 'M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z',
                },
                {
                  title: t('advantages.rfqTitle'),
                  body: t('advantages.rfqBody'),
                  icon: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
                },
                {
                  title: isIndia ? t('bullets.invoices') : tAbroad('invoices'),
                  body: isIndia ? t('advantages.invoicesBody') : tAbroad('invoicesBody'),
                  icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
                },
                {
                  title: t('advantages.supportTitle'),
                  body: isIndia ? t('advantages.supportBody') : tAbroad('supportBody'),
                  icon: 'M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z',
                },
              ].map(f => (
                <div
                  key={f.title}
                  className="bg-surface-elevated rounded-2xl border border-border-default p-6 max-md:p-4 hover:border-accent-500 transition-colors"
                >
                  <div className="w-12 h-12 rounded-xl bg-accent-500/10 flex items-center justify-center mb-4">
                    <svg className="w-6 h-6 text-accent-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={f.icon} />
                    </svg>
                  </div>
                  <h3 className="text-lg font-bold text-foreground mb-2">{f.title}</h3>
                  <p className="text-sm text-foreground-secondary leading-relaxed">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="py-16 sm:py-20 border-b border-border-default bg-surface-secondary">
          <div className="container mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground mb-3">{t('steps.title')}</h2>
              <p className="text-foreground-secondary">
                {t('steps.subtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
              {[
                { n: '1', title: t('steps.registerTitle'), body: isIndia ? t('steps.registerBody') : tAbroad('registerBody') },
                { n: '2', title: t('steps.verifyTitle'), body: t('steps.verifyBody') },
                { n: '3', title: t('steps.browseTitle'), body: t('steps.browseBody') },
                { n: '4', title: t('steps.orderTitle'), body: isIndia ? t('steps.orderBody') : tAbroad('orderBody') },
              ].map(step => (
                <div key={step.n} className="bg-surface-elevated rounded-2xl border border-border-default p-6 max-md:p-4">
                  <div className="w-10 h-10 rounded-full bg-accent-500 text-white font-extrabold flex items-center justify-center mb-3">
                    {step.n}
                  </div>
                  <h3 className="text-base font-bold text-foreground mb-1.5">{step.title}</h3>
                  <p className="text-sm text-foreground-secondary leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="py-16 sm:py-20 border-b border-border-default">
          <div className="container mx-auto px-4 sm:px-6 max-w-3xl">
            <div className="text-center mb-10">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground mb-3">{t('faq.title')}</h2>
            </div>
            <div className="space-y-3">
              {[
                {
                  q: t('faq.approvalQ'),
                  a: isIndia ? t('faq.approvalA') : tAbroad('approvalA'),
                },
                {
                  q: t('faq.creditQ'),
                  a: isIndia ? t('faq.creditA') : tAbroad('creditA'),
                },
                {
                  q: t('faq.pricingQ'),
                  a: t('faq.pricingA'),
                },
                {
                  q: t('faq.catalogQ'),
                  a: isIndia ? t('faq.catalogA') : tAbroad('catalogA'),
                },
              ].map(item => (
                <details key={item.q} className="group bg-surface-elevated rounded-xl border border-border-default">
                  <summary className="flex items-center justify-between gap-3 min-h-11 p-4 cursor-pointer list-none">
                    <span className="min-w-0 font-semibold text-foreground">{item.q}</span>
                    <svg
                      className="w-5 h-5 shrink-0 text-foreground-secondary group-open:rotate-180 transition-transform"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </summary>
                  <p className="text-sm text-foreground-secondary leading-relaxed px-4 pb-4">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <div className="px-3 sm:px-6 md:px-8 py-3 md:py-6">
          <div
            className="relative rounded-2xl overflow-hidden shadow-2xl py-12 sm:py-20 text-center"
            style={{ background: '#0d0d0d' }}
          >
            <div className="absolute inset-0">
              <img
                src="/images/business-hero.webp"
                alt=""
                className="absolute end-0 top-0 h-full w-[70%] sm:w-[65%] object-cover object-center opacity-40"
              />
              <div className="absolute inset-0 bg-gradient-to-r rtl:bg-gradient-to-l from-[#0d0d0d] via-[#0d0d0d]/90 to-[#0d0d0d]/60" />
            </div>
            <div className="relative z-10 container mx-auto px-4 sm:px-6">
              <h2 className="text-3xl sm:text-4xl font-black text-white mb-3">{t('cta.title')}</h2>
              <p className="text-white/60 mb-8 max-w-xl mx-auto text-sm">
                {t('cta.body')}
              </p>
              <div className="flex flex-wrap gap-3 justify-center">
                <Link
                  href={bp('/business/signup', host)}
                  className="inline-flex items-center gap-2 px-7 py-3.5 max-md:min-h-control bg-accent-500 hover:bg-accent-400 text-white font-black rounded-xl shadow-lg shadow-accent-500/25 transition-all text-sm"
                >
                  {t('registerBusiness')}
                  <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
                <Link
                  href={bp('/business/signin', host)}
                  className="inline-flex items-center px-7 py-3.5 max-md:min-h-control bg-white/10 hover:bg-white/20 text-white font-bold rounded-xl border border-white/15 transition-all text-sm"
                >
                  {t('signIn')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer>
        <LanguageSwitcher showLabel className="flex justify-center px-4 py-5" />
      </footer>
    </div>
  )
}
