import { Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { asLocale } from '@jeffi/i18n'
import { ecomMetadata, ecomOrigin, faqLd, organizationLd, websiteLd } from '@controller/lib/ecom/seo'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import JsonLd from '../JsonLd'
import { faqs } from '../_sections/faq-items'
import DemoStage from '../_demo/DemoStage'
import { FilmRow, FilmSound, HeroFilm } from '../_demo/DemoVideos'
import { DEMO_VIDEOS_READY, FEATURE_FILMS, HERO_FILM } from '../_demo/demo-videos'
import HowItWorks from '../_sections/HowItWorks'
import Faq from '../_sections/Faq'
import AppsGrid from '../_sections/AppsGrid'
import ApiServices from '../_sections/ApiServices'
import { domainAnswer, fromLabel, inrPrice, loadPlanFacts, plansLine } from '../_sections/plan-facts'
import { Display, Pill } from '../_ui'
import { SHOWCASE_SIGNUP, ShowcaseOffer } from '../_ui/ShowcaseOffer'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { CountUp, Reveal, Stagger, StaggerItem, Zari } from '../_ui/motion'
import { APP_GROUPS, appPlanTags } from '../apps'
import { INDIA_ONLY } from '../tools/registry'
import { HeroShapes, WordReveal } from './Hero'
import ServicesStrip from './ServicesStrip'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/', title: t('meta.homeTitle'), description: t('meta.homeDescription') })
}

// intlOpen: stores outside India can sign up, so the "open outside India" chip shows. The GST chip hides abroad (CSS).
function HeroCopy({ beside, facts, intlOpen }: { beside?: boolean; facts: string; intlOpen: boolean }) {
  const t = useTranslations('controller.ecom')
  const chips: [string, string?][] = [
    [t('site.home.v2.heroChip1')],
    [t('site.home.v2.heroChip2')],
    [t('site.home.v2.heroChip3'), INDIA_ONLY],
    ...(intlOpen ? [[t('site.home.v2.heroChipAbroad')] as [string]] : []),
  ]
  const chipCls = 'inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--org-gold)] px-3 py-1 text-xs font-semibold text-foreground-secondary'
  return (
    <div>
      <Display as="h1" className={beside ? 'text-5xl sm:text-7xl lg:text-7xl xl:text-8xl max-w-4xl' : 'text-5xl sm:text-7xl lg:text-8xl max-w-4xl'}>
        <WordReveal text={t('site.home.heroLine1')} />
        <br />
        <WordReveal text={t('site.home.heroLine2')} className="ecom-accent-text" delay={0.25} />
      </Display>
      <Reveal delay={0.35}>
        <p className="mt-5 sm:mt-8 text-lg sm:text-xl text-foreground-secondary max-w-2xl leading-relaxed">
          {t('site.home.heroBody')}
        </p>
        <div className="mt-8 flex flex-col items-stretch gap-3 sm:mt-10 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
          <Pill href="/signup" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.home.startStore')}</Pill>
          <Pill href={SHOWCASE_SIGNUP} tone="sand" className="w-full sm:w-auto px-6 py-4 text-base">{t('site.showcaseOffer.cta', { days: SHOWCASE_TRIAL_DAYS })}</Pill>
          <a
            href="#demo-stage"
            className="font-display font-bold text-base ecom-accent-text hover:underline max-md:flex max-md:min-h-control max-md:items-center max-md:justify-center max-sm:rounded-full max-sm:bg-[var(--org-sand)]"
          >
            {beside ? t('site.home.tryDemo') : t('site.home.seeDemo')}
          </a>
        </div>
        <ul className="mt-6 flex flex-wrap gap-2 max-sm:justify-center">
          {chips.map(([c, cls]) => (
            <li key={c} className={cls ? `${chipCls} ${cls}` : chipCls}>
              <Check className="h-3.5 w-3.5 shrink-0 org-gold-text" aria-hidden />
              <span className="min-w-0 break-words">{c}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-foreground-muted max-sm:text-center">{facts}</p>
      </Reveal>
    </div>
  )
}

// The burgundy band: the lowest plan price before GST and what the platform holds, all counted from live data (plans) and the app list.
function PricingTeaser({ fromInr, plans }: { fromInr: number | null; plans: number }) {
  const t = useTranslations('controller.ecom')
  const apps = APP_GROUPS.flatMap(g => g.apps).length
  const stats: { label: string; value: number }[] = [
    ...(plans > 0 ? [{ label: t('site.home.v2.bandPlans'), value: plans }] : []),
    { label: t('site.home.v2.bandApps'), value: apps },
    { label: t('site.home.v2.bandGroups'), value: APP_GROUPS.length },
  ]
  return (
    <section className="org-band-burgundy relative isolate w-full overflow-hidden px-4 sm:px-6 lg:px-12 py-14 sm:py-24">
      <div aria-hidden className="ecom-float-slow absolute -top-16 -end-16 -z-10 h-64 w-64 rounded-full border border-[var(--org-gold)] opacity-40" />
      <div aria-hidden className="ecom-float absolute -bottom-20 start-1/3 -z-10 h-48 w-48 rounded-full bg-[var(--org-burgundy-bright)] opacity-20" />
      <Reveal>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--org-gold)]">{t('site.home.v2.bandEyebrow')}</p>
        <h2 className="mt-3 max-w-3xl font-display font-black text-3xl sm:text-4xl lg:text-5xl leading-[1.05] tracking-tight">{t('site.home.v2.bandTitle')}</h2>
      </Reveal>
      <div className="mt-10 flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
        <Reveal className="min-w-0 max-w-full" delay={0.1}>
          <p className="text-base opacity-80">{fromInr ? t('site.home.v2.bandFrom') : t('site.home.pricing')}</p>
          <div className="mt-2 font-display font-black text-5xl sm:text-6xl lg:text-7xl leading-none break-words">
            {fromInr ? (
              <>
                <CountUp value={fromInr} format="inr" decimals={Number.isInteger(fromInr) ? 0 : 2} />
                <span className="text-2xl lg:text-3xl">{t('site.home.perMonthGst')}</span>
              </>
            ) : (
              t('site.home.paidPlans')
            )}
          </div>
          <p className="mt-4 sm:mt-5 text-base sm:text-lg opacity-80 max-w-2xl">{t('site.home.teaserBody')}</p>
          <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-4">
            <Pill href="/signup" tone="gold" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.home.startStore')}</Pill>
            <Pill href="/pricing" tone="onBand" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.home.comparePlans')}</Pill>
          </div>
          <ShowcaseOffer onBand className="mt-5" />
        </Reveal>
        <Stagger className="grid shrink-0 grid-cols-3 gap-3 sm:gap-4 lg:w-[28rem]">
          {stats.map(s => (
            <StaggerItem key={s.label} className="min-w-0 rounded-3xl border border-[rgb(243_228_204/0.2)] p-4 sm:p-5">
              <div className="font-display font-black text-4xl sm:text-5xl leading-none text-[var(--org-gold)]">
                <CountUp value={s.value} />
              </div>
              <div className="mt-2 text-xs sm:text-sm opacity-80 break-words">{s.label}</div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  )
}

export default async function EcomLandingPage() {
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const t = await getTranslations('controller.ecom')
  const facts = plansLine(t, fromInr)
  const [origin, locale] = [await ecomOrigin(), asLocale(await getLocale())]
  const domain = domainAnswer(t, plans)
  const intlOpen = await intlSignupsEnabled()
  const pricingNote = fromInr ? t('site.faq.pricingNoteFrom', { price: fromLabel(t, fromInr) }) : t('site.faq.pricingNote')
  return (
    <div className="bg-surface text-foreground relative isolate overflow-hidden">
      <JsonLd data={[organizationLd(origin), websiteLd(origin, locale), faqLd(faqs(t, domain, pricingNote))]} />
      {/* ── Hero ── */}
      <section className="relative">
        <HeroShapes />
        {DEMO_VIDEOS_READY ? (
          <FilmSound>
            <div className="relative w-full px-4 sm:px-6 lg:px-12 pt-10 pb-8 sm:pt-24 sm:pb-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-center">
              <HeroCopy beside facts={facts} intlOpen={intlOpen} />
              <HeroFilm film={HERO_FILM} />
            </div>
            <div className="relative w-full px-4 sm:px-6 lg:px-12 pb-12 sm:pb-16">
              <FilmRow films={FEATURE_FILMS} />
            </div>
          </FilmSound>
        ) : (
          <div className="relative w-full px-4 sm:px-6 lg:px-12 pt-10 pb-10 sm:pt-28 sm:pb-12">
            <HeroCopy facts={facts} intlOpen={intlOpen} />
          </div>
        )}

        <div id="demo-stage" className="relative w-full px-4 sm:px-6 lg:px-12 pb-14 sm:pb-20 scroll-mt-24">
          <DemoStage />
        </div>
      </section>

      <Zari className="mx-4 sm:mx-6 lg:mx-12" />
      <ServicesStrip />
      <HowItWorks fromInr={fromInr} />
      <AppsGrid tags={appPlanTags(plans, matrix)} />
      <Zari className="mx-4 sm:mx-6 lg:mx-12" />
      <ApiServices />
      <PricingTeaser fromInr={fromInr} plans={plans.length} />

      <Faq domainAnswer={domain} pricingNote={pricingNote} />
    </div>
  )
}
