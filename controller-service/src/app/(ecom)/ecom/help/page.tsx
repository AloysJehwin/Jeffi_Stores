import { getLocale, getTranslations } from 'next-intl/server'
import type { ReactNode } from 'react'
import { ArrowRight, Mail, MessageCircle, Rocket } from 'lucide-react'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import Link from '../EcomLink'
import Faq from '../_sections/Faq'
import { domainAnswer, fromLabel, loadPlanFacts } from '../_sections/plan-facts'
import { FilmRow, FilmSound } from '../_demo/DemoVideos'
import { DEMO_VIDEOS_READY, FEATURE_FILMS, HERO_FILM } from '../_demo/demo-videos'
import { Display, Eyebrow, Slash } from '../_ui'
import { SUPPORT_EMAIL } from '../_ui/contact'
import { visitorPrices } from '../_ui/page-prices'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/help', title: t('help.metaTitle'), description: t('help.metaDescription') })
}

const pad = 'w-full px-4 sm:px-6 lg:px-12'
const more = 'ecom-focus inline-flex items-center gap-1 text-sm font-semibold ecom-accent-text hover:underline max-md:min-h-control'

/** Help, the third entry of the top bar: ways to reach us, the films, the questions and what the bar no longer lists. */
export default async function EcomHelpPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const [{ country }, locale] = await Promise.all([searchParams, getLocale()])
  const [t, { plans, fromInr }, prices] = await Promise.all([getTranslations('controller.ecom'), loadPlanFacts(), visitorPrices(country, locale)])
  const pricingNote = fromInr ? t('site.faq.pricingNoteFrom', { price: fromLabel(t, fromInr) }) : t('site.faq.pricingNote')
  return (
    <div className="text-foreground">
      <header className={`${pad} pt-10 pb-8 sm:pt-16 sm:pb-12`}>
        <Eyebrow>{t('help.navLabel')}</Eyebrow>
        <Display as="h1" className="mt-3 max-w-3xl text-4xl sm:text-5xl lg:text-6xl">{t('help.title')}</Display>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-foreground-secondary">{t('help.body')}</p>
      </header>

      <section aria-label={t('help.waysLabel')} className={pad}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Way icon={<MessageCircle className="h-5 w-5" aria-hidden />} title={t('help.owners.title')} text={t('help.owners.body')}>
            <Link href="/dashboard" className={more}>
              {t('help.owners.dashboard')}
              <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
            </Link>
            <Link href="/dashboard/problems" className={more}>{t('problems.title')}</Link>
          </Way>
          <Way icon={<Mail className="h-5 w-5" aria-hidden />} title={t('help.contact.title')} text={t('help.contact.body')}>
            <a href={`mailto:${SUPPORT_EMAIL}`} className={`${more} break-all`}>{SUPPORT_EMAIL}</a>
          </Way>
          <Way icon={<Rocket className="h-5 w-5" aria-hidden />} title={t('help.start.title')} text={t('help.start.body')}>
            <Link href="/signup" className={more}>
              {t('site.home.startStore')}
              <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
            </Link>
            <Link href="/pricing" className={more}>{t('site.home.comparePlans')}</Link>
          </Way>
        </ul>
      </section>

      {DEMO_VIDEOS_READY && (
        <section id="films" aria-labelledby="help-films" className={`${pad} scroll-mt-24 pt-14 sm:pt-20`}>
          <h2 id="help-films" className="font-display text-2xl font-black text-foreground sm:text-3xl"><Slash />{t('help.films.title')}</h2>
          <p className="mt-2 max-w-2xl text-foreground-secondary">{t('help.films.body')}</p>
          <div className="mt-6">
            <FilmSound>
              <FilmRow films={[HERO_FILM, ...FEATURE_FILMS]} cols={2} />
            </FilmSound>
          </div>
        </section>
      )}

      <div id="questions" className="scroll-mt-24">
        <Faq domainAnswer={domainAnswer(t, plans)} pricingNote={pricingNote} showcasePrice={prices.showcase_site.text} />
      </div>

      <section aria-labelledby="help-more" className={`${pad} pb-14 sm:pb-20`}>
        <h2 id="help-more" className="font-display text-2xl font-black text-foreground sm:text-3xl"><Slash />{t('help.more.title')}</h2>
        <ul className="mt-6 grid gap-6 border-t border-border-default pt-6 sm:grid-cols-3 sm:gap-8">
          <More href="/tools" title={t('site.footer.tools')} text={t('help.more.tools')} />
          <More href="/#apis" title={t('site.nav.apis')} text={t('help.more.apis')} />
          <More href="/partners" title={t('site.footer.partners')} text={t('help.more.partners')} />
        </ul>
      </section>
    </div>
  )
}

function Way({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <li className="org-mist flex min-w-0 flex-col rounded-3xl p-6">
      <span className="org-accent-text inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-elevated">{icon}</span>
      <h2 className="mt-4 font-display text-xl font-black text-foreground">{title}</h2>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-foreground-secondary">{text}</p>
      <div className="mt-4 flex flex-col items-start gap-2">{children}</div>
    </li>
  )
}

function More({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <li className="min-w-0">
      <Link href={href} className="ecom-focus group inline-flex items-center gap-1 font-display text-lg font-black text-foreground hover:underline max-md:min-h-control">
        {title}
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none" aria-hidden />
      </Link>
      <p className="mt-1 text-sm leading-relaxed text-foreground-secondary">{text}</p>
    </li>
  )
}
