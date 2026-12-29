import { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { asLocale, offeredLocales } from '@jeffi/i18n'
import { ecomMetadata, ecomOrigin, faqLd, organizationLd, websiteLd } from '@controller/lib/ecom/seo'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import JsonLd from '../JsonLd'
import { faqs } from '../_sections/faq-items'
import DemoStage from '../_demo/DemoStage'
import HowItWorks from '../_sections/HowItWorks'
import Faq from '../_sections/Faq'
import AppsGrid from '../_sections/AppsGrid'
import ApiServices from '../_sections/ApiServices'
import { domainAnswer, fromLabel, loadPlanFacts, plansLine } from '../_sections/plan-facts'
import { Display, Eyebrow, Pill } from '../_ui'
import { visitorPrices } from '../_ui/page-prices'
import { ShowcaseOffer } from '../_ui/ShowcaseOffer'
import { CountUp, Reveal, Stagger, StaggerItem, Zari } from '../_ui/motion'
import { APP_GROUPS, appPlanTags } from '../apps'
import { HeroShapes } from './Hero'
import HeroStart from './HeroStart'
import Proof from './Proof'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/', title: t('meta.homeTitle'), description: t('meta.homeDescription') })
}

// Our own shop: the root domain whose ecom. host this is.
const ownShopUrl = (origin: string) => origin.replace('://ecom.', '://')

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

// In the order an owner asks: what do I get (their store, under their name), can I trust it, what is in it, can I try
// it, how do I start, what does it cost, the questions. Tools, APIs and partners are in the footer and on /help.
export default async function EcomLandingPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const t = await getTranslations('controller.ecom')
  const facts = plansLine(t, fromInr)
  const [origin, locale] = [await ecomOrigin(), asLocale(await getLocale())]
  const domain = domainAnswer(t, plans)
  const intlOpen = await intlSignupsEnabled()
  const pricingNote = fromInr ? t('site.faq.pricingNoteFrom', { price: fromLabel(t, fromInr) }) : t('site.faq.pricingNote')
  const showcasePrice = (await visitorPrices((await searchParams).country, locale)).showcase_site.text
  return (
    <div className="bg-surface text-foreground relative isolate overflow-hidden">
      <JsonLd data={[organizationLd(origin), websiteLd(origin, locale), faqLd(faqs(t, domain, pricingNote, showcasePrice))]} />
      <section className="relative">
        <HeroShapes />
        <HeroStart facts={facts} abroad={intlOpen} />
      </section>
      <Proof storeUrl={ownShopUrl(origin)} languages={offeredLocales().length} />
      <AppsGrid tags={appPlanTags(plans, matrix)} />
      <section id="demo-stage" className="w-full scroll-mt-24 px-4 pb-14 sm:px-6 sm:pb-20 lg:px-12">
        <Reveal>
          <Eyebrow>{t('site.home.v3.demo.eyebrow')}</Eyebrow>
          <Display className="mt-3 max-w-3xl text-3xl sm:text-4xl lg:text-5xl">{t('site.home.v3.demo.title')}</Display>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-foreground-secondary">{t('site.home.v3.demo.body')}</p>
        </Reveal>
        <div className="mt-8 sm:mt-10">
          <DemoStage />
        </div>
      </section>
      <Zari className="mx-4 sm:mx-6 lg:mx-12" />
      <HowItWorks fromInr={fromInr} />
      <PricingTeaser fromInr={fromInr} plans={plans.length} />
      <ApiServices />
      <Faq domainAnswer={domain} pricingNote={pricingNote} showcasePrice={showcasePrice} />
    </div>
  )
}
