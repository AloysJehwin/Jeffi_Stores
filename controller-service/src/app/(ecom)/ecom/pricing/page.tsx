import { Fragment, type ReactNode } from 'react'
import Link from '../EcomLink'
import { getLocale, getTranslations } from 'next-intl/server'
import { asLocale } from '@jeffi/i18n'
import { ecomMetadata, ecomOrigin, faqLd, softwareLd } from '@controller/lib/ecom/seo'
import JsonLd from '../JsonLd'
import { Check as CheckIcon } from 'lucide-react'
import {
  listPlans,
  planFeatureMatrix,
  COMPARISON_ROWS,
  SIGNUP_CREDIT_INR,
} from '@/lib/tenant-registry'
import { addonPrices } from '@/lib/billing/requested-addons'
import { loadUsdInr } from '@/lib/billing/fx'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import type { AddonPrice } from '@/lib/billing/addons'
import { SHOWCASE_FREE_DAYS, SHOWCASE_PRICE_INR } from '@/lib/showcase/types'
import PricingCards from './PricingCards'
import { Usd, UsdPrices } from './UsdPrices'
import { ApiArt, FaqList, ScrollItem, ScrollRow, ShowcaseArt } from './PricingMotion'
import { Reveal, Stagger, StaggerItem, Zari } from '../_ui/motion'
import { Eyebrow } from '../_ui'
import { SHOWCASE_SIGNUP } from '../_ui/ShowcaseOffer'
import { floorPrices } from '@controller/lib/compute/floor-prices'
import { domainAllowanceText, domainAnswer, inrPrice } from '../_sections/plan-facts'
import { groupLabel, rowLabel } from './rows'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/pricing', title: t('pricing.metaTitle'), description: t('pricing.metaDescription') })
}

function Check({ label }: { label: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      className="w-5 h-5 mx-auto org-sage-text"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.4}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  )
}
function Dash({ label }: { label: string }) {
  return <span aria-label={label} role="img" className="text-foreground-muted">—</span>
}

export default async function PricingPage() {
  const [plans, matrix, prices, addons, fx, intlOpen] = await Promise.all([
    listPlans('store', { cached: true }),
    planFeatureMatrix(),
    floorPrices(),
    addonPrices().catch((): AddonPrice[] => []),
    loadUsdInr().catch(() => null),
    intlSignupsEnabled(),
  ])
  const floors = prices?.floors ?? null
  const t = await getTranslations('controller.ecom')
  const ordered = [...plans].sort((a, b) => a.tier - b.tier)

  const has = (planSlug: string, scopeKey: string | null) => {
    if (scopeKey === null) return true
    return matrix[planSlug]?.has(scopeKey) ?? false
  }

  const groups = Array.from(new Set(COMPARISON_ROWS.map(r => r.group)))
  const cols = { gridTemplateColumns: `repeat(${ordered.length}, minmax(0, 1fr))` }
  const gstPct = `${Math.round((prices?.gstRate ?? 0.18) * 100)}%`
  // Prices are before GST ("₹X/mo + GST"); no figure when they can't be computed.
  const fromLabel = (p: { slug: string }) => {
    const inr = floors?.[p.slug]
    return inr == null ? '' : t('pricing.fromPerMonthGst', { price: inrPrice(inr) })
  }
  // Every store runs on its own server with Postgres on it, and may move it to a dedicated RDS database; on Basic at a price.
  const rdsExtra = (slug: string) => prices?.rdsExtra[slug]
  const dedicatedDb = (slug: string, cls: string) => {
    const extra = rdsExtra(slug)
    return extra == null ? (
      <Check label={t('pricing.included')} />
    ) : (
      <span className={`text-xs text-foreground-muted ${cls}`}>
        {t('pricing.extraPerMonthGst', { price: inrPrice(extra) })}
        <Usd inr={extra} className="block" />
      </span>
    )
  }
  const addonPrice = (id: string) => addons.find(a => a.id === id)?.priceInr
  const perMonth = (inr: number | undefined) => (inr == null ? null : t('pricing.perMonth', { price: inrPrice(inr) }))

  // Rows outside the plan features: `cell` differs by plan, `all` is the same on every plan (`usd`: its rupee amount).
  type Extra = { label: string; cell?: (p: (typeof ordered)[number], cls: string) => ReactNode; all?: string | null; usd?: number }
  const extraGroups: { group: string; rows: Extra[] }[] = [
    {
      group: t('pricing.groups.domain'),
      rows: [
        { label: t('pricing.extra.customDomain'), cell: p => domainAllowanceText(t, p.max_custom_domains) },
        { label: t('pricing.extra.ownServer'), cell: () => <Check label={t('pricing.included')} /> },
        { label: t('pricing.extra.managedDb'), cell: (p, cls) => dedicatedDb(p.slug, cls) },
      ],
    },
    {
      group: t('pricing.groups.addons'),
      rows: [
        { label: t('pricing.extra.dailyPayouts'), all: t('pricing.extra.dailyPayoutsFee') },
        { label: t('pricing.extra.removeAds'), all: perMonth(addonPrice('ad_free')), usd: addonPrice('ad_free') },
        { label: t('pricing.extra.ownNumbers'), all: perMonth(addonPrice('messaging')), usd: addonPrice('messaging') },
      ].filter(r => r.all),
    },
  ]

  const faqItems = [
    [t('pricing.faq.limitedQ'), t('pricing.faq.limitedA')],
    [t('pricing.faq.includesQ'), t('pricing.faq.includesA', { gst: gstPct })],
    [t('pricing.faq.yearlyQ'), t('pricing.faq.yearlyA')],
    [t('pricing.faq.payoutsQ'), t('pricing.faq.payoutsA')],
    [t('pricing.faq.domainQ'), domainAnswer(t, plans)],
    [t('pricing.faq.upgradeQ'), t('pricing.faq.upgradeA')],
    [t('pricing.faq.gstQ'), t('pricing.faq.gstA')],
  ].map(([q, a]) => ({ q, a }))
  const [origin, locale] = [await ecomOrigin(), asLocale(await getLocale())]
  const software = softwareLd({ origin, locale, description: t('meta.description'), plans: ordered.map(p => ({ name: p.name, monthlyInr: floors?.[p.slug] })) })

  return (
    <UsdPrices rate={fx?.rate ?? null}>
    <div className="text-foreground">
      <JsonLd data={[software, faqLd(faqItems)]} />
      {/* Header */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="ecom-float-slow absolute -top-28 -end-24 -z-10 h-[300px] w-[300px] rounded-full sm:-top-36 sm:h-[460px] sm:w-[460px]" style={{ background: 'radial-gradient(circle at 30% 30%, var(--org-gold-soft), var(--org-sand) 60%, transparent 72%)' }} />
        <div aria-hidden className="ecom-float absolute top-24 end-[18%] -z-10 hidden h-14 w-14 rounded-full sm:block" style={{ background: 'var(--org-gold)', opacity: 0.55 }} />
        <div aria-hidden className="ecom-float absolute bottom-6 start-[44%] -z-10 hidden h-24 w-24 rotate-12 rounded-[2rem] sm:block" style={{ background: 'var(--org-rose-deep)', opacity: 0.5 }} />
        <div className="w-full px-4 sm:px-6 lg:px-12 pt-12 pb-8 sm:pt-20 sm:pb-10">
          <Reveal>
            <Eyebrow>{t('pricing.heroEyebrow')}</Eyebrow>
            <h1 className="mt-3 font-display font-black text-5xl lg:text-7xl tracking-tight">{t('pricing.title')}</h1>
            <p className="mt-4 sm:mt-5 text-lg text-foreground-secondary max-w-2xl">
              {t('pricing.intro')}
            </p>
            {intlOpen && <p className="mt-3 text-base text-foreground-secondary max-w-2xl">{t('pricing.sellAnywhere')}</p>}
            <p className="mt-4 inline-flex items-center gap-2 text-xs text-foreground-muted">
              <span aria-hidden className="ecom-live-dot" />
              {t('pricing.liveNote')}
            </p>
          </Reveal>
        </div>
        <Zari />
      </section>

      {/* Interactive plan cards with monthly/yearly toggle */}
      <section className="w-full px-4 sm:px-6 lg:px-12 pt-10 pb-8 sm:pt-14 sm:pb-10">
        <PricingCards plans={plans} fromInr={floors} gstRate={prices?.gstRate} />
      </section>

      {/* What every plan includes */}
      <section className="w-full px-4 sm:px-6 lg:px-12 pb-12 sm:pb-16">
        <Reveal className="rounded-3xl sm:rounded-[2rem] org-gold-soft px-5 py-6 sm:px-8">
          <h2 className="font-display font-black text-xl sm:text-2xl">{t('pricing.includes.title')}</h2>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(['storefront', 'server', 'gst', 'cancel'] as const).map(k => (
              <li key={k} className="flex gap-2 text-sm text-foreground-secondary">
                <CheckIcon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 ecom-accent-text" />
                {t(`pricing.includes.${k}`)}
              </li>
            ))}
          </ul>
        </Reveal>
      </section>

      {/* Detailed comparison table */}
      <section className="w-full px-4 sm:px-6 lg:px-12 pb-16 sm:pb-24">
        <Reveal><h2 className="font-display font-black text-3xl lg:text-4xl mb-6 sm:mb-10">{t('pricing.compare')}</h2></Reveal>
        <div className="md:hidden">
          <div style={cols} className="sticky top-14 z-10 grid rounded-2xl bg-surface-secondary px-2 py-2.5 shadow-sm">
            {ordered.map(p => (
              <div
                key={p.slug}
                className={`min-w-0 px-0.5 text-center text-[11px] leading-tight font-semibold break-words ${p.slug === 'growth' ? 'ecom-accent-text' : 'text-foreground'}`}
              >
                {p.name}
                <div className="mt-0.5 text-[10px] font-normal text-foreground-muted">
                  {fromLabel(p)}
                  <Usd inr={floors?.[p.slug]} className="block" />
                </div>
              </div>
            ))}
          </div>
          {groups.map(group => (
            <div key={group} className="mt-6">
              <div className="px-1 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{groupLabel(t, group)}</div>
              <ul className="mt-2 rounded-2xl bg-surface-elevated divide-y divide-border-default/60">
                {COMPARISON_ROWS.filter(r => r.group === group).map(row => (
                  <ScrollItem key={row.label} className="px-2 py-3">
                    <div className="px-1 text-sm text-foreground-secondary">{rowLabel(t, row.label)}</div>
                    <div style={cols} className="mt-2 grid">
                      {ordered.map(p => (
                        <div key={p.slug} className="flex justify-center">
                          {has(p.slug, row.scopeKey) ? <Check label={t('pricing.included')} /> : <Dash label={t('pricing.notIncluded')} />}
                        </div>
                      ))}
                    </div>
                  </ScrollItem>
                ))}
              </ul>
            </div>
          ))}
          {extraGroups.map(({ group, rows }) => (
            <div key={group} className="mt-6">
              <div className="px-1 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{group}</div>
              <ul className="mt-2 rounded-2xl bg-surface-elevated divide-y divide-border-default/60">
                {rows.map(({ label, cell, all, usd }) => (
                  <ScrollItem key={label} className="px-2 py-3">
                    <div className="px-1 text-sm text-foreground-secondary">{label}</div>
                    <div style={cols} className="mt-2 grid">
                      {cell ? (
                        ordered.map(p => (
                          <div key={p.slug} className="flex min-w-0 justify-center text-center text-xs text-foreground-muted break-words">
                            {cell(p, 'break-words')}
                          </div>
                        ))
                      ) : (
                        <div className="col-span-full text-center text-xs text-foreground-muted">{t('pricing.onEveryPlan', { value: all! })}<Usd inr={usd} className="ms-1" /></div>
                      )}
                    </div>
                  </ScrollItem>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="hidden md:block w-full rounded-[2rem] bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="sticky top-14 z-10 bg-surface-secondary rounded-ss-[2rem] text-start px-5 py-4 font-semibold text-foreground w-2/5">{t('pricing.feature')}</th>
                {ordered.map(p => (
                  <th
                    key={p.slug}
                    className={`sticky top-14 z-10 bg-surface-secondary px-4 py-4 text-center font-semibold last:rounded-se-[2rem] ${p.slug === 'growth' ? 'ecom-accent-text' : 'text-foreground'}`}
                  >
                    {p.name}
                    <div className="text-xs font-normal text-foreground-muted">
                      {fromLabel(p)}
                      <Usd inr={floors?.[p.slug]} className="block" />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(group => (
                <Fragment key={group}>
                  <tr className="bg-surface-secondary/50">
                    <td
                      colSpan={ordered.length + 1}
                      className="px-5 py-2 text-xs font-semibold uppercase tracking-widest text-foreground-muted"
                    >
                      {groupLabel(t, group)}
                    </td>
                  </tr>
                  {COMPARISON_ROWS.filter(r => r.group === group).map(row => (
                    <ScrollRow key={row.label} className="border-t border-border-default/60 hover:bg-surface-secondary/30">
                      <td className="px-5 py-3 text-foreground-secondary">{rowLabel(t, row.label)}</td>
                      {ordered.map(p => (
                        <td key={p.slug} className="px-4 py-3 text-center">
                          {has(p.slug, row.scopeKey) ? <Check label={t('pricing.included')} /> : <Dash label={t('pricing.notIncluded')} />}
                        </td>
                      ))}
                    </ScrollRow>
                  ))}
                </Fragment>
              ))}
              {extraGroups.map(({ group, rows }) => (
                <Fragment key={group}>
                  <tr className="bg-surface-secondary/50">
                    <td
                      colSpan={ordered.length + 1}
                      className="px-5 py-2 text-xs font-semibold uppercase tracking-widest text-foreground-muted"
                    >
                      {group}
                    </td>
                  </tr>
                  {rows.map(({ label, cell, all, usd }) => (
                    <ScrollRow key={label} className="border-t border-border-default/60 hover:bg-surface-secondary/30">
                      <td className="px-5 py-3 text-foreground-secondary">{label}</td>
                      {cell ? (
                        ordered.map(p => (
                          <td key={p.slug} className="px-4 py-3 text-center text-xs text-foreground-muted">
                            {cell(p, '')}
                          </td>
                        ))
                      ) : (
                        <td colSpan={ordered.length} className="px-4 py-3 text-center text-xs text-foreground-muted">
                          {t('pricing.onEveryPlan', { value: all! })}
                          <Usd inr={usd} className="ms-1" />
                        </td>
                      )}
                    </ScrollRow>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-center mt-8 sm:mt-10">
          <Link
            href="/signup"
            className="ecom-accent-bg ecom-sheen block w-full sm:inline-block sm:w-auto px-8 py-4 rounded-full text-white font-display font-bold text-lg transition-colors max-md:min-h-control max-md:py-1 max-md:leading-6"
          >
            {t('pricing.startStore')}
          </Link>
        </div>
      </section>

      {/* The products that don't need a store */}
      <section className="w-full px-4 sm:px-6 lg:px-12 pb-16 sm:pb-24">
        <Reveal>
          <h2 className="font-display font-black text-3xl lg:text-4xl">{t('pricing.noStore.title')}</h2>
          <p className="mt-3 text-foreground-secondary max-w-2xl">{t('pricing.noStore.body')}</p>
        </Reveal>
        <Stagger className="mt-6 sm:mt-10 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-5">
          {[
            {
              title: 'Showcase',
              art: <ShowcaseArt />,
              copy: t('pricing.noStore.showcaseCopy'),
              price: t('pricing.noStore.showcasePrice', { days: String(SHOWCASE_FREE_DAYS), price: inrPrice(SHOWCASE_PRICE_INR) }),
              usd: SHOWCASE_PRICE_INR,
              cta: t('pricing.noStore.showcaseCta'),
              href: SHOWCASE_SIGNUP,
              tone: 'org-sand',
            },
            {
              title: t('pricing.noStore.apiTitle'),
              art: <ApiArt />,
              copy: t('pricing.noStore.apiCopy'),
              price: t('pricing.noStore.apiPrice', { credit: inrPrice(SIGNUP_CREDIT_INR) }),
              usd: SIGNUP_CREDIT_INR,
              cta: t('pricing.noStore.apiCta'),
              href: '/signup',
              tone: 'org-rose',
            },
          ].map(({ title, art, copy, price, usd, cta, href, tone }) => (
            <StaggerItem key={title} className="flex min-w-0">
              <div className={`ecom-lift min-w-0 flex-1 rounded-3xl sm:rounded-[2rem] p-6 sm:p-8 flex flex-col ${tone}`}>
                {art}
                <h3 className="mt-4 font-display font-black text-2xl">{title}</h3>
                <p className="mt-2 text-sm text-foreground-secondary flex-1">{copy}</p>
                <p className="mt-4 text-sm font-semibold text-foreground">
                  {price}
                  <Usd inr={usd} className="ms-2 font-normal text-foreground-muted" />
                </p>
                <Link
                  href={href}
                  className="ecom-accent-bg ecom-sheen mt-6 self-stretch sm:self-start text-center px-6 py-3 max-md:py-2 sm:py-2.5 min-h-[44px] max-md:min-h-control rounded-full text-sm font-display font-bold text-white transition-colors"
                >
                  {cta}
                </Link>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* FAQ */}
      <section className="w-full px-4 sm:px-6 lg:px-12 pb-16 sm:pb-24 pt-4 sm:pt-8">
        <Reveal><h2 className="font-display font-black text-3xl lg:text-4xl mb-6 sm:mb-10">{t('pricing.faq.title')}</h2></Reveal>
        <FaqList items={faqItems} />
      </section>
    </div>
    </UsdPrices>
  )
}
