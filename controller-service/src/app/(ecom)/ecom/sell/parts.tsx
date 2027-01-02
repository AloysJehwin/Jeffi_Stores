import type { ReactNode } from 'react'
import { ArrowRight, Check, Store } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { faqLd } from '@controller/lib/ecom/seo'
import Link from '../EcomLink'
import JsonLd from '../JsonLd'
import { Display, Eyebrow, Pill, Slash } from '../_ui'
import { Art } from '../_ui/art'
import { Reveal, Stagger, StaggerItem } from '../_ui/motion'
import { appPlanTags } from '../apps'
import CtaBand from '../apps/CtaBand'
import AppDemo from '../apps/_demos'
import { loadPlanFacts, plansLine } from '../_sections/plan-facts'
import { IndiaBadge } from '../_visitor/Visitor'
import { FaqList } from '../pricing/PricingMotion'
import { SELL_TOPICS, sellChannelList } from './pages'

// i18n-keys: controller.ecom.sell.channels.*
// i18n-keys: controller.ecom.sell.topics.*

const WIDE = 'w-full px-4 sm:px-6 lg:px-12'
const CARD = 'ecom-lift ecom-focus flex h-full min-w-0 flex-col rounded-2xl bg-surface-elevated p-5 sm:p-6'

/** A marketplace's letters on its own colour, as in the admin (never its logo). */
export function ChannelMark({ letters, color, className = '' }: { letters: string; color: string; className?: string }) {
  return <span aria-hidden style={{ backgroundColor: color }} className={`grid h-11 w-11 shrink-0 place-items-center rounded-full font-display text-base font-medium text-white ${className}`}>{letters}</span>
}

export function Section({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={`${WIDE} py-10 sm:py-16 ${className}`}>
      <Reveal><h2 className="font-display text-3xl font-black sm:text-5xl"><Slash />{title}</h2></Reveal>
      <div className="mt-6 sm:mt-10">{children}</div>
    </section>
  )
}

export async function Hero({ crumb, mark, title, headline, intro, demo, channel }: { crumb?: string; mark?: ReactNode; title: string; headline?: string; intro: string; demo: string; channel?: string }) {
  const t = await getTranslations('controller.ecom')
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const tag = appPlanTags(plans, matrix).marketplaces
  return (
    <section className={`${WIDE} pb-10 pt-6 sm:pb-16 sm:pt-10`}>
      {crumb && (
        <nav className="mb-6 text-sm text-foreground-muted sm:mb-8">
          <Link href="/sell" className="-my-3 inline-block py-3 hover:text-foreground max-md:min-w-control">{t('sell.eyebrow')}</Link>
          <span className="mx-2">/</span>
          <span className="text-foreground-secondary">{crumb}</span>
        </nav>
      )}
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[1fr_1.4fr]">
        <Reveal className="min-w-0">
          {mark}
          {!crumb && <Eyebrow>{t('sell.eyebrow')}</Eyebrow>}
          <Display as="h1" className="mt-3 text-[2.5rem] leading-[1.03] sm:text-6xl lg:text-7xl">{title}</Display>
          {headline && <p className="mt-4 break-words font-display text-xl font-medium leading-snug sm:text-2xl">{headline}</p>}
          <p className="mt-4 break-words text-base text-foreground-secondary sm:text-lg">{intro}</p>
          <IndiaBadge className="mt-4" />
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Pill href="/signup" className="min-h-12 w-full px-7 sm:w-auto">{t('apps.startStore')}</Pill>
            <Pill href={crumb ? '/sell' : '/pricing'} tone="mist" className="min-h-12 w-full sm:w-auto">{crumb ? t('sell.all') : t('apps.comparePlans')}</Pill>
          </div>
          <p className="mt-3 text-sm text-foreground-muted">{[tag ? t('apps.detail.comesWith', { plan: tag }) : null, plansLine(t, fromInr)].filter(Boolean).join(' · ')}</p>
        </Reveal>
        <Reveal delay={0.12} className="min-w-0"><AppDemo slug={demo} channel={channel} /></Reveal>
      </div>
    </section>
  )
}

export function Points({ items }: { items: string[] }) {
  return (
    <Stagger as="ul" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {items.map(x => (
        <StaggerItem as="li" key={x}>
          <div className="flex h-full items-start gap-3 rounded-2xl bg-surface-elevated p-5 sm:p-6">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full org-ink-bg"><Check className="h-4 w-4" /></span>
            <span className="min-w-0 break-words pt-0.5 text-base sm:text-lg">{x}</span>
          </div>
        </StaggerItem>
      ))}
    </Stagger>
  )
}

/** The marketplaces as cards, without the one the page is about. */
export async function Channels({ without }: { without?: string }) {
  const t = await getTranslations('controller.ecom')
  return (
    <Stagger as="ul" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {sellChannelList().filter(c => c.id !== without).map(c => (
        <StaggerItem as="li" key={c.id}>
          <Link href={`/sell/${c.id}`} className={CARD}>
            <span className="flex items-center gap-3">
              <ChannelMark {...c.mark} />
              <span className="min-w-0 break-words font-display text-xl font-medium">{c.name}</span>
              <ArrowRight aria-hidden className="ms-auto h-4 w-4 shrink-0 text-foreground-muted rtl:-scale-x-100" />
            </span>
            <span className="mt-4 break-words text-foreground-secondary">{t(`sell.channels.${c.id}.line`)}</span>
          </Link>
        </StaggerItem>
      ))}
      {without && (
        <StaggerItem as="li">
          <Link href="/sell" className={CARD}>
            <span className="flex items-center gap-3">
              <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full org-ink-bg"><Store className="h-5 w-5" /></span>
              <span className="min-w-0 break-words font-display text-xl font-medium">{t('sell.all')}</span>
              <ArrowRight aria-hidden className="ms-auto h-4 w-4 shrink-0 text-foreground-muted rtl:-scale-x-100" />
            </span>
            <span className="mt-4 break-words text-foreground-secondary">{t('sell.title')}</span>
          </Link>
        </StaggerItem>
      )}
    </Stagger>
  )
}

export async function Topics({ without }: { without?: string }) {
  const t = await getTranslations('controller.ecom')
  const topics = SELL_TOPICS.filter(s => s.slug !== without)
  return (
    <Stagger as="ul" className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${topics.length === 3 ? 'lg:grid-cols-3' : ''}`}>
      {topics.map(s => (
        <StaggerItem as="li" key={s.slug}>
          <Link href={`/sell/${s.slug}`} className={CARD}>
            <span className="flex items-start justify-between gap-4">
              <span className="min-w-0 break-words font-display text-2xl font-medium">{t(`sell.topics.${s.slug}.name`)}</span>
              <span aria-hidden className="w-24 shrink-0"><Art kind={s.art} /></span>
            </span>
            <span className="mt-4 break-words text-foreground-secondary">{t(`sell.topics.${s.slug}.headline`)}</span>
          </Link>
        </StaggerItem>
      ))}
    </Stagger>
  )
}

/** Questions and the last call to sign up, the same on every page of the series. */
export async function SellEnd({ title }: { title: string }) {
  const t = await getTranslations('controller.ecom')
  const { fromInr } = await loadPlanFacts()
  const faq = [1, 2, 3].map(n => ({ q: t(`sell.faq.q${n}`), a: t(`sell.faq.a${n}`) }))
  return (
    <>
      <JsonLd data={[faqLd(faq)]} />
      <Section title={t('sell.faqTitle')}><FaqList items={faq} /></Section>
      <CtaBand title={title} body={t('apps.detail.ctaBody')} note={plansLine(t, fromInr)} primary={{ href: '/signup', label: t('apps.startStore') }} secondary={{ href: '/pricing', label: t('apps.comparePlans') }} />
    </>
  )
}
