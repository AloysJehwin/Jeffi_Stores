import { getTranslations } from 'next-intl/server'
import { ecomMetadata, faqLd } from '@controller/lib/ecom/seo'
import { partnerTerms } from '@controller/lib/partners/config'
import JsonLd from '../JsonLd'
import { FaqList } from '../pricing/PricingMotion'
import { Eyebrow, NumberBadge, Pill, SandCard } from '../_ui'
import { Reveal, Zari } from '../_ui/motion'
import ApplyClient from './ApplyClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/partners', title: t('partners.metaTitle'), description: t('partners.metaDescription') })
}

const FOR = ['ca', 'dealer', 'agency', 'creator'] as const
const GET = ['commission', 'dashboard', 'link'] as const
const STEPS = ['apply', 'share', 'earn'] as const
const FAQ = [1, 2, 3, 4, 5] as const

// The partner programme: who it is for, what partners get, three steps, an FAQ and the application form. The rate and the
// months come from lib/partners/config.ts (PARTNER_COMMISSION_PCT / _MONTHS), never from copy.
// i18n-keys: controller.ecom.partners.for.*
// i18n-keys: controller.ecom.partners.get.*
// i18n-keys: controller.ecom.partners.steps.*
export default async function PartnersPage() {
  const t = await getTranslations('controller.ecom')
  const { pct, months } = partnerTerms()
  const terms = { pct, months }
  const faqItems = FAQ.map(n => ({ q: t(`partners.faq.q${n}`, terms), a: t(`partners.faq.a${n}`, terms) }))

  return (
    <div className="text-foreground">
      <JsonLd data={[faqLd(faqItems)]} />
      <section className="relative overflow-hidden">
        <div aria-hidden className="ecom-float-slow absolute -top-28 -end-24 -z-10 h-[260px] w-[260px] rounded-full sm:-top-36 sm:h-[400px] sm:w-[400px]" style={{ background: 'radial-gradient(circle at 30% 30%, var(--org-gold-soft), var(--org-sand) 60%, transparent 72%)' }} />
        <div className="w-full px-4 sm:px-6 lg:px-12 pt-10 pb-8 sm:pt-16 sm:pb-12">
          <Reveal>
            <Eyebrow>{t('partners.eyebrow')}</Eyebrow>
            <h1 className="mt-3 max-w-3xl font-display font-black text-4xl sm:text-5xl lg:text-6xl tracking-tight break-words">{t('partners.title')}</h1>
            <p className="mt-4 max-w-2xl text-lg text-foreground-secondary">{t('partners.lead', terms)}</p>
            <Pill href="#apply" className="mt-6 min-h-11 max-md:min-h-control">{t('partners.cta')}</Pill>
          </Reveal>
        </div>
        <Zari />
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 py-10 sm:py-14">
        <h2 className="font-display font-black text-2xl sm:text-3xl mb-6">{t('partners.forTitle')}</h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FOR.map(k => (
            <li key={k}>
              <SandCard className="h-full">
                <h3 className="font-display font-black text-xl break-words">{t(`partners.for.${k}.title`)}</h3>
                <p className="mt-2 text-sm text-foreground-secondary">{t(`partners.for.${k}.body`)}</p>
              </SandCard>
            </li>
          ))}
        </ul>
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-10 sm:pb-14">
        <h2 className="font-display font-black text-2xl sm:text-3xl mb-6">{t('partners.getTitle')}</h2>
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {GET.map(k => (
            <li key={k} className="min-w-0 rounded-3xl border border-border-default bg-surface-elevated p-5 sm:p-6">
              <h3 className="font-display font-black text-lg break-words">{t(`partners.get.${k}.title`)}</h3>
              <p className="mt-2 text-sm text-foreground-secondary">{t(`partners.get.${k}.body`, terms)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-10 sm:pb-14">
        <h2 className="font-display font-black text-2xl sm:text-3xl mb-6">{t('partners.stepsTitle')}</h2>
        <ol className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map((k, i) => (
            <li key={k} className="flex min-w-0 items-start gap-4">
              <NumberBadge n={i + 1} className="shrink-0" />
              <div className="min-w-0">
                <h3 className="font-display font-black text-lg break-words">{t(`partners.steps.${k}.title`)}</h3>
                <p className="mt-1 text-sm text-foreground-secondary">{t(`partners.steps.${k}.body`, terms)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-10 sm:pb-14">
        <h2 className="font-display font-black text-2xl sm:text-3xl mb-6">{t('partners.faqTitle')}</h2>
        <FaqList items={faqItems} />
      </section>

      <section id="apply" className="w-full scroll-mt-20 px-4 sm:px-6 lg:px-12 pb-14 sm:pb-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="font-display font-black text-2xl sm:text-3xl">{t('partners.form.title')}</h2>
          <p className="mt-2 mb-6 text-foreground-secondary">{t('partners.form.intro')}</p>
          <ApplyClient />
        </div>
      </section>
    </div>
  )
}
