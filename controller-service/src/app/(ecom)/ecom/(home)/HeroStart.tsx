'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { useEcomHref } from '../EcomLink'
import { Display } from '../_ui'
import { Reveal } from '../_ui/motion'
import { ShowcaseOffer } from '../_ui/ShowcaseOffer'
import { STORE_NAME_MAX } from '../_ui/store-name'
import { WordReveal } from './Hero'
import StorePreview from './StorePreview'

/**
 * The first screen: what it is, one field and one button to start, and beside it the store they would get under the
 * name they type. A plain GET form, so /signup?name= works before the page's script has loaded.
 */
export default function HeroStart({ facts, abroad }: { facts: string; abroad: boolean }) {
  const t = useTranslations('controller.ecom')
  const localize = useEcomHref()
  const [name, setName] = useState('')
  return (
    <div className="relative grid w-full gap-12 px-4 pt-10 pb-14 sm:px-6 sm:pt-20 sm:pb-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center lg:gap-16 lg:px-12">
      <div className="min-w-0">
        {abroad && (
          <p className="mb-5 inline-flex max-w-full rounded-full border border-[var(--org-gold)] px-3 py-1 text-xs font-semibold text-foreground-secondary">
            {t('site.home.v2.heroChipAbroad')}
          </p>
        )}
        <Display as="h1" className="max-w-3xl text-4xl sm:text-6xl xl:text-7xl">
          <WordReveal text={t('site.home.heroLine1')} />
          <br />
          <WordReveal text={t('site.home.heroLine2')} className="ecom-accent-text" delay={0.25} />
        </Display>
        <Reveal delay={0.35}>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-foreground-secondary sm:mt-6 sm:text-xl">{t('site.home.heroBody')}</p>
          <form action={localize('/signup')} method="get" className="mt-6 max-w-xl sm:mt-8">
            <label htmlFor="hero-shop-name" className="mb-2 block text-sm font-semibold text-foreground">
              {t('site.home.v3.start.label')}
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="hero-shop-name"
                name="name"
                value={name}
                onChange={e => setName(e.target.value)}
                maxLength={STORE_NAME_MAX}
                autoComplete="organization"
                placeholder={t('site.home.v3.start.placeholder')}
                dir="auto"
                className="h-12 max-md:h-control min-w-0 shrink-0 rounded-full sm:flex-1 border border-border-secondary bg-surface-elevated px-5 text-[16px] text-foreground placeholder:text-foreground-muted ecom-field"
              />
              <button
                type="submit"
                className="ecom-accent-bg ecom-sheen inline-flex h-12 max-md:h-control shrink-0 items-center justify-center gap-2 rounded-full px-7 font-display text-base font-bold"
              >
                {t('site.home.startStore')}
                <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
              </button>
            </div>
            <p className="mt-3 text-sm text-foreground-muted">{facts}</p>
          </form>
          <ShowcaseOffer className="mt-5" />
        </Reveal>
      </div>
      <StorePreview name={name} />
    </div>
  )
}
