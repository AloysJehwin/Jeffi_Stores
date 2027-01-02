import { useTranslations } from 'next-intl'
import { cookies, headers } from 'next/headers'
import { getLocale, getTranslations } from 'next-intl/server'
import { asLocale, offeredLocales } from '@jeffi/i18n'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { ATTRIBUTION_COOKIE, byOurLink, decodeAttribution, parseAttribution } from '@controller/lib/attribution/capture'
import { ecomMetadata, ecomOrigin, faqLd, organizationLd, websiteLd } from '@controller/lib/ecom/seo'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import JsonLd from '../JsonLd'
import { faqs } from '../_sections/faq-items'
import DemoStage from '../_demo/DemoStage'
import HowItWorks from '../_sections/HowItWorks'
import Faq from '../_sections/Faq'
import { INDIA_ONLY } from '../tools/registry'
import { Channels, Section as SellSection } from '../sell/parts'
import AppsGrid from '../_sections/AppsGrid'
import ApiServices from '../_sections/ApiServices'
import { domainAnswer, fromLabel, loadPlanFacts, plansLine } from '../_sections/plan-facts'
import { Display, Eyebrow, Pill, Slash } from '../_ui'
import { visitorPrices } from '../_ui/page-prices'
import { ShowcaseOffer } from '../_ui/ShowcaseOffer'
import { CountUp, Reveal, Stagger, StaggerItem } from '../_ui/motion'
import { APP_GROUPS, appPlanTags } from '../apps'
import AskProvider from './AskProvider'
import DemoGate from './DemoGate'
import HomeDesk from './HomeDesk'
import Proof from './Proof'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/', title: t('meta.homeTitle'), description: t('meta.homeDescription') })
}

// Our own shop: the root domain whose ecom. host this is.
const ownShopUrl = (origin: string) => origin.replace('://ecom.', '://')

// The dark band: the lowest plan price before GST and what the platform holds, all counted from live data (plans) and the app list.
function PricingTeaser({ fromInr, plans }: { fromInr: number | null; plans: number }) {
  const t = useTranslations('controller.ecom')
  const apps = APP_GROUPS.flatMap(g => g.apps).length
  const stats: { label: string; value: number }[] = [
    ...(plans > 0 ? [{ label: t('site.home.v2.bandPlans'), value: plans }] : []),
    { label: t('site.home.v2.bandApps'), value: apps },
    { label: t('site.home.v2.bandGroups'), value: APP_GROUPS.length },
  ]
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-14 sm:py-24">
      <Reveal>
        <p className="text-base text-foreground-muted">{t('site.home.v2.bandEyebrow')}</p>
        <h2 className="mt-3 max-w-3xl font-display font-black text-3xl sm:text-5xl leading-[1.05]"><Slash />{t('site.home.v2.bandTitle')}</h2>
      </Reveal>
      <div className="mt-10 flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
        <Reveal className="min-w-0 max-w-full" delay={0.1}>
          <p className="text-base text-foreground-muted">{fromInr ? t('site.home.v2.bandFrom') : t('site.home.pricing')}</p>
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
          <p className="mt-4 sm:mt-5 text-base sm:text-lg text-foreground-secondary max-w-2xl">{t('site.home.teaserBody')}</p>
          <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-4">
            <Pill href="/signup" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.home.startStore')}</Pill>
            <Pill href="/pricing" tone="mist" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.home.comparePlans')}</Pill>
          </div>
          <ShowcaseOffer className="mt-5" />
        </Reveal>
        <Stagger className="grid shrink-0 grid-cols-3 gap-3 sm:gap-4 lg:w-[28rem]">
          {stats.map(s => (
            <StaggerItem key={s.label} className="min-w-0 rounded-2xl bg-surface-elevated p-4 sm:p-5">
              <div className="font-display font-black text-4xl sm:text-5xl leading-none">
                <CountUp value={s.value} />
              </div>
              <div className="mt-2 text-sm text-foreground-muted break-words">{s.label}</div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  )
}

async function signedIn(): Promise<boolean> {
  const [jar, h] = await Promise.all([cookies(), headers()])
  const signals = { userAgent: h.get('user-agent'), acceptLanguage: h.get('accept-language'), uaPlatform: h.get('sec-ch-ua-platform') }
  return !!(await resolveOwnerSession(jar.get(OWNER_COOKIE)?.value, signals as any).catch(() => null))
}

type Query = { country?: string } & Record<string, string | string[] | undefined>

/** Came by our mail or film, now or on an earlier visit: the demo opens without a sign-in. */
async function invited(query: Query): Promise<boolean> {
  const earlier = (await cookies()).get(ATTRIBUTION_COOKIE)?.value
  return byOurLink(parseAttribution(query)) || byOurLink(decodeAttribution(earlier))
}

// The desk first (type or pick, then sign in), and under it, in the order an owner asks: can I trust it, what is in it,
// can I try it, how do I start, what does it cost, the questions. Tools, APIs and partners are in the footer and on /help.
export default async function EcomLandingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const t = await getTranslations('controller.ecom')
  const facts = plansLine(t, fromInr)
  const [origin, locale] = [await ecomOrigin(), asLocale(await getLocale())]
  const domain = domainAnswer(t, plans)
  const intlOpen = await intlSignupsEnabled()
  const pricingNote = fromInr ? t('site.faq.pricingNoteFrom', { price: fromLabel(t, fromInr) }) : t('site.faq.pricingNote')
  const query = await searchParams
  const inside = await signedIn()
  const demoOpen = inside || (await invited(query))
  const showcasePrice = (await visitorPrices(query.country, locale)).showcase_site.text
  const questions = faqs(t, domain, pricingNote, showcasePrice)
  return (
    <AskProvider signedIn={inside} demoOpen={demoOpen}>
      <div className="text-foreground relative isolate overflow-hidden">
        <JsonLd data={[organizationLd(origin), websiteLd(origin, locale), faqLd(questions)]} />
        <HomeDesk facts={facts} from={fromInr ? fromLabel(t, fromInr) : null} abroad={intlOpen} faqs={questions} />
        <Proof storeUrl={ownShopUrl(origin)} languages={offeredLocales().length} />
        <AppsGrid tags={appPlanTags(plans, matrix)} />
        <SellSection title={t('sell.title')} className={INDIA_ONLY}>
          <p className="-mt-2 mb-6 max-w-2xl text-lg text-foreground-secondary sm:-mt-4 sm:mb-8">{t('sell.intro')}</p>
          <Channels />
        </SellSection>
        <section id="demo-stage" className="w-full scroll-mt-24 px-4 pb-14 sm:px-6 sm:pb-20 lg:px-12">
          <Reveal>
            <Eyebrow>{t('site.home.v3.demo.eyebrow')}</Eyebrow>
            <Display className="mt-3 max-w-3xl text-3xl sm:text-5xl">{t('site.home.v3.demo.title')}</Display>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-foreground-secondary">{demoOpen ? t('site.home.v3.demo.bodyOpen') : t('site.home.v3.demo.body')}</p>
          </Reveal>
          <div className="mt-8 sm:mt-10">
            <DemoGate>
              <DemoStage />
            </DemoGate>
          </div>
        </section>
        <HowItWorks fromInr={fromInr} />
        <PricingTeaser fromInr={fromInr} plans={plans.length} />
        <ApiServices />
        <Faq domainAnswer={domain} pricingNote={pricingNote} showcasePrice={showcasePrice} />
      </div>
    </AskProvider>
  )
}
