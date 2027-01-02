'use client'

import { useTranslations } from 'next-intl'
import { Reveal } from '../_ui/motion'
import { presetLabel } from '../_compute/labels'
import type { PresetKey } from '@/lib/compute/spec'
import { bookAmount, bookMoney, type PlanPriceBook, type PriceInterval } from '@controller/lib/region/plan-price-book'
import { Slash } from '../_ui'

const ORDER: PresetKey[] = ['shared', 'basic', 'small', 'medium', 'large', 'xlarge']

/** Every server size against every plan, for the interval: with the database on the server, and on its own. */
export default function PriceSizes({ book, interval }: { book: PlanPriceBook; interval: PriceInterval }) {
  const t = useTranslations('controller.ecom')
  // i18n-keys: controller.ecom.compute.preset.*
  const blurb = (k: PresetKey) => t(`compute.preset.${k}.blurb`)
  const sizes = ORDER.filter(k => book.plans.some(p => p.sizes.some(s => s.size === k)))
  const cols = { gridTemplateColumns: `repeat(${book.plans.length}, minmax(0, 1fr))` }
  const per = interval === 'yearly' ? t('pricing.book.perYear') : t('pricing.book.perMonth')

  const cell = (slug: string, size: PresetKey) => {
    const plain = bookAmount(book, slug, size, interval)
    const ownDb = bookAmount(book, slug, size, interval, { dedicatedDb: true })
    if (!plain) return <span className="text-foreground-muted" aria-label={t('pricing.book.notOnPlan')}>—</span>
    return (
      <span className="block tabular-nums" data-size-price={`${slug}:${size}`}>
        <span className="font-semibold text-foreground">{bookMoney(book, plain.total)}</span>
        <span className="text-xs text-foreground-muted">{per}</span>
        {ownDb && <span className="mt-0.5 block text-[11px] text-foreground-muted">{t('pricing.book.ownDbPrice', { price: bookMoney(book, ownDb.total) })}</span>}
      </span>
    )
  }

  if (!sizes.length) return null
  return (
    <section className="mt-12 sm:mt-16" aria-labelledby="price-sizes">
      <Reveal>
        <h2 id="price-sizes" className="font-display text-2xl font-black sm:text-3xl"><Slash />{t('pricing.book.sizesTitle')}</h2>
        <p className="mt-2 max-w-2xl text-sm text-foreground-secondary">
          {book.tax.shown ? t('pricing.book.sizesIntroTax', { tax: book.tax.name ?? '' }) : t('pricing.book.sizesIntro')}
        </p>
      </Reveal>

      <div className="mt-5 md:hidden">
        <div style={cols} className="grid rounded-2xl bg-surface-secondary px-2 py-2.5 text-center text-[11px] font-semibold">
          {book.plans.map(p => <div key={p.slug} className="min-w-0 break-words px-0.5">{p.name}</div>)}
        </div>
        <ul className="mt-2 divide-y divide-border-default/60 rounded-2xl bg-surface-elevated">
          {sizes.map(k => (
            <li key={k} className="px-2 py-3">
              <div className="px-1 text-sm font-medium text-foreground">{presetLabel(t, k)}</div>
              <div style={cols} className="mt-2 grid text-center text-xs">
                {book.plans.map(p => <div key={p.slug} className="min-w-0 px-0.5">{cell(p.slug, k)}</div>)}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 hidden w-full rounded-3xl bg-surface-elevated md:block">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="rounded-ss-[2rem] bg-surface-secondary px-5 py-4 text-start font-semibold text-foreground">{t('pricing.book.sizeCol')}</th>
              {book.plans.map(p => (
                <th key={p.slug} className="bg-surface-secondary px-4 py-4 text-center font-semibold text-foreground last:rounded-se-[2rem]">{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sizes.map(k => (
              <tr key={k} className="border-t border-border-default/60">
                <td className="px-5 py-3">
                  <div className="font-medium text-foreground">{presetLabel(t, k)}</div>
                  <div className="text-xs text-foreground-muted">{blurb(k)}</div>
                </td>
                {book.plans.map(p => (
                  <td key={p.slug} className="px-4 py-3 text-center">{cell(p.slug, k)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
