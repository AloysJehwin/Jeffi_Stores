import type { ReactNode } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { asLocale } from '@jeffi/i18n'
import { ecomMetadata, ecomOrigin, faqLd, toolLd } from '@controller/lib/ecom/seo'
import Link from '../EcomLink'
import JsonLd from '../JsonLd'
import CtaBand from '../apps/CtaBand'
import { FaqList } from '../pricing/PricingMotion'
import { Eyebrow } from '../_ui'
import { SHOWCASE_SIGNUP, ShowcaseOffer } from '../_ui/ShowcaseOffer'
import { Reveal, Zari } from '../_ui/motion'
import { INDIA_ONLY, TOOLS, isIndiaTool, type ToolKey } from './registry'
import { IndiaBadge } from '../_visitor/Visitor'

const FAQ_COUNT = 3

const pathOf = (key: ToolKey) => `/tools/${TOOLS.find(t => t.key === key)!.slug}`

export async function toolMetadata(key: ToolKey) {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: pathOf(key), title: t(`tools.${key}.metaTitle`), description: t(`tools.${key}.metaDescription`) })
}

/** Page frame shared by the free tools: heading, the tool, a plain explainer, FAQ with structured data, and the store invitation. */
export default async function ToolShell({ toolKey, children }: { toolKey: ToolKey; children: ReactNode }) {
  const [t, origin, locale] = await Promise.all([getTranslations('controller.ecom'), ecomOrigin(), getLocale().then(asLocale)])
  const slug = TOOLS.find(x => x.key === toolKey)!.slug
  const faqItems = Array.from({ length: FAQ_COUNT }, (_, i) => ({ q: t(`tools.${toolKey}.faq${i + 1}q`), a: t(`tools.${toolKey}.faq${i + 1}a`) }))
  const software = toolLd({ origin, locale, path: pathOf(toolKey), name: t(`tools.${toolKey}.name`), description: t(`tools.${toolKey}.metaDescription`) })
  const others = TOOLS.filter(x => x.key !== toolKey)
  const tags = `utm_source=ecom_tools&utm_medium=tool&utm_campaign=${slug}`

  return (
    <div className="text-foreground">
      <JsonLd data={[software, faqLd(faqItems)]} />
      <section className="relative overflow-hidden">
        <div aria-hidden className="ecom-float-slow absolute -top-28 -end-24 -z-10 h-[260px] w-[260px] rounded-full sm:-top-36 sm:h-[400px] sm:w-[400px]" style={{ background: 'radial-gradient(circle at 30% 30%, var(--org-gold-soft), var(--org-sand) 60%, transparent 72%)' }} />
        <div className="w-full px-4 sm:px-6 lg:px-12 pt-10 pb-6 sm:pt-16 sm:pb-8">
          <Reveal>
            <Eyebrow><Link href="/tools" className="hover:underline">{t('tools.eyebrow')}</Link></Eyebrow>
            <h1 className="mt-3 font-display font-black text-4xl sm:text-5xl lg:text-6xl tracking-tight break-words">{t(`tools.${toolKey}.title`)}</h1>
            {isIndiaTool(toolKey) && <IndiaBadge className="mt-3" />}
            <p className="mt-4 text-lg text-foreground-secondary max-w-2xl">{t(`tools.${toolKey}.lead`)}</p>
            <p className="mt-3 text-xs text-foreground-muted">{t('tools.privacyNote')}</p>
          </Reveal>
        </div>
        <Zari />
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 py-8 sm:py-12">{children}</section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-12 sm:pb-16">
        <div className="max-w-3xl">
          <h2 className="font-display font-black text-2xl sm:text-3xl">{t('tools.aboutTitle')}</h2>
          {[1, 2, 3].map(n => <p key={n} className="mt-4 text-foreground-secondary leading-relaxed">{t(`tools.${toolKey}.explain${n}`)}</p>)}
        </div>
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-12 sm:pb-16">
        <h2 className="font-display font-black text-2xl sm:text-3xl mb-6 sm:mb-8">{t('tools.faqTitle')}</h2>
        <FaqList items={faqItems} />
      </section>

      <section className="w-full px-4 sm:px-6 lg:px-12 pb-4">
        <h2 className="font-display font-black text-xl">{t('tools.moreTitle')}</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {others.map(o => (
            <li key={o.slug} className={isIndiaTool(o.key) ? INDIA_ONLY : undefined}>
              <Link href={`/tools/${o.slug}`} className="inline-flex min-h-11 max-md:min-h-control items-center rounded-full org-sand org-sand-hover px-4 py-2 text-sm font-semibold ecom-focus">{t(`tools.${o.key}.name`)}</Link>
            </li>
          ))}
        </ul>
      </section>

      <CtaBand
        title={t('tools.cta.title')}
        body={t('tools.cta.body')}
        note={t('tools.cta.note')}
        primary={{ href: `/signup?${tags}`, label: t('tools.cta.button') }}
        secondary={{ href: '/tools', label: t('tools.cta.all') }}
        after={<ShowcaseOffer onBand href={`${SHOWCASE_SIGNUP}&${tags}`} />}
      />
    </div>
  )
}
