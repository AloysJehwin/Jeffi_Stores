'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LookIcon, LookNote, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { BrowserFrame } from '../../../BrowserFrame'
import { CountUp, Reveal, Zari } from '../../../_ui/motion'
import { LiveFrame, Tilt } from '../SitePreview'

const DAY = 86_400_000
const STEPS = ['tell', 'design', 'publish'] as const
// Gold and white washes: opacity modifiers on the palette tokens emit no CSS.
const edge = 'rgb(201 162 78 / 0.35)'
const wash = 'rgb(255 255 255 / 0.07)'

/** A figure on the band. Drawn bottom up: what comes first in the markup sits lowest. */
function Stat({ label, value, format, sub }: { label: string; value: number; format?: 'inr'; sub?: ReactNode }) {
  const { look, attrs } = useOwnCard()
  // On the dark band a tint is a deeper wash of the colour, not the light card tint.
  const box: CSSProperties = look?.tint && look.color ? { borderColor: look.color, background: `color-mix(in srgb, ${look.color} 25%, transparent)` } : { borderColor: edge, background: wash }
  const cls = 'flex min-w-0 flex-col-reverse justify-end rounded-2xl max-md:rounded-xl border p-4'
  const inner = (
    <>
      {look?.after}
      {sub && !look?.hideSub && <p className="mt-0.5 break-words text-xs opacity-80">{sub}</p>}
      <p className="mt-1 break-words text-xs">
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </p>
      <p className={`font-display ${valueSize(look, 'text-2xl', 'text-xl', 'text-3xl')} font-black leading-none [overflow-wrap:anywhere] ${valueSize(look, 'sm:text-3xl', 'sm:text-2xl', 'sm:text-4xl')}`} style={{ color: 'var(--org-gold)', ...valueStyle(look) }}>
        <CountUp value={value} format={format} />
      </p>
    </>
  )
  return look?.href ? (
    <Link href={look.href} data-widget={attrs['data-widget']} className={cls} style={box}>
      {inner}
    </Link>
  ) : (
    <div data-widget={attrs['data-widget']} className={cls} style={box}>
      {inner}
    </div>
  )
}

/** A draft's way to being online. */
function DraftSteps({ current }: { current: number }) {
  const t = useTranslations('controller.ecom')
  return (
    <ol className="space-y-3">
      {/* i18n-keys: controller.ecom.showcase.home.steps.* */}
      {STEPS.map((id, i) => (
        <Reveal as="li" key={id} delay={0.15 + i * 0.07} y={10} className="flex gap-3 rounded-2xl max-md:rounded-xl border p-4" style={{ borderColor: i === current ? 'var(--org-gold)' : edge, background: i === current ? wash : 'transparent' }}>
          <span
            aria-hidden
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold"
            style={i < current ? { background: 'var(--org-gold)', borderColor: 'var(--org-gold)', color: 'var(--org-burgundy)' } : { borderColor: edge }}
          >
            {i < current ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
          </span>
          <span className="min-w-0 break-words">
            <span className="block text-sm font-bold">{t(`showcase.home.steps.${id}.title`)}</span>
            <span className="mt-0.5 block text-xs">{t(`showcase.home.steps.${id}.body`)}</span>
          </span>
        </Reveal>
      ))}
    </ol>
  )
}

/** The site in a browser frame, beside what is known about it. */
export default function SiteHero({ s }: { s: ShowcaseConsoleState }) {
  const t = useTranslations('controller.ecom')
  // Read after mounting, so the server and the browser draw the same first page.
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => setNow(Date.now()), [])
  const draft = s.status === 'draft'
  const sincePublish = now && s.status === 'live' && s.publishedAt ? Math.max(0, Math.floor((now - Date.parse(s.publishedAt)) / DAY)) : null
  const freeLeft = now && s.free && s.trialEndsAt ? Math.max(0, Math.ceil((Date.parse(s.trialEndsAt) - now) / DAY)) : null

  return (
    <Reveal>
      <section className="org-band-burgundy relative overflow-hidden rounded-2xl max-md:rounded-xl">
        <Zari />
        <div className="relative grid grid-cols-1 gap-6 max-md:gap-4 p-4 sm:p-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center">
          <Tilt>
            <div className="relative">
              <BrowserFrame caption={s.host} alt={t('showcase.preview.title', { name: s.name })}>
                <LiveFrame url={s.previewUrl} name={s.name} status={s.status} />
              </BrowserFrame>
              {/* The whole preview opens the site; keyboards use the header's Open site link. */}
              {s.status === 'live' && <a href={s.previewUrl} target="_blank" rel="noopener noreferrer" aria-hidden tabIndex={-1} title={t('showcase.actions.openSite')} className="absolute inset-0" />}
            </div>
          </Tilt>
          <div className="min-w-0">
            <p className="mb-3 text-xs font-bold" style={{ color: 'var(--org-gold)' }}>
              {draft ? t('showcase.home.howTitle') : t('showcase.site.stats.title')}
            </p>
            {draft ? (
              <DraftSteps current={s.hasPage ? 2 : 0} />
            ) : (
              <WidgetArea area="portal.showcase.site.kpis" className="grid grid-cols-2 gap-3">
                <Stat key="new_enquiries" label={t('showcase.site.stats.newEnquiries')} value={s.unreadLeads} />
                {sincePublish !== null && <Stat key="days_published" label={t('showcase.site.stats.daysPublished')} value={sincePublish} />}
                {freeLeft !== null && <Stat key="free_days_left" label={t('showcase.site.stats.freeDaysLeft')} value={freeLeft} />}
                <Stat key="per_month" label={t('showcase.site.stats.perMonth')} value={s.priceInr} format="inr" />
              </WidgetArea>
            )}
          </div>
        </div>
      </section>
    </Reveal>
  )
}
