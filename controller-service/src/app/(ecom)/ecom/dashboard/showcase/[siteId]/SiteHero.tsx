'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { BrowserFrame } from '../../../BrowserFrame'
import { CountUp, Reveal, Zari } from '../../../_ui/motion'
import { LiveFrame, Tilt } from '../SitePreview'

const DAY = 86_400_000
const STEPS = ['tell', 'design', 'publish'] as const
// Gold and white washes: opacity modifiers on the palette tokens emit no CSS.
const edge = 'rgb(201 162 78 / 0.35)'
const wash = 'rgb(255 255 255 / 0.07)'

function Stat({ label, value, format }: { label: string; value: number; format?: 'inr' }) {
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end rounded-2xl border p-4" style={{ borderColor: edge, background: wash }}>
      <dt className="mt-1 break-words text-xs">{label}</dt>
      <dd className="font-display text-2xl font-black leading-none [overflow-wrap:anywhere] sm:text-3xl" style={{ color: 'var(--org-gold)' }}>
        <CountUp value={value} format={format} />
      </dd>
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
        <Reveal as="li" key={id} delay={0.15 + i * 0.07} y={10} className="flex gap-3 rounded-2xl border p-4" style={{ borderColor: i === current ? 'var(--org-gold)' : edge, background: i === current ? wash : 'transparent' }}>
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
      <section className="org-band-burgundy relative overflow-hidden rounded-[2rem]">
        <Zari />
        <span aria-hidden className="ecom-float pointer-events-none absolute -end-10 -top-10 h-40 w-40 rounded-full" style={{ background: 'rgb(201 162 78 / 0.14)' }} />
        <span aria-hidden className="ecom-float-slow pointer-events-none absolute -bottom-14 start-1/3 h-48 w-48 rounded-full" style={{ background: wash }} />
        <div className="relative grid grid-cols-1 gap-6 max-md:gap-4 p-4 sm:p-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center">
          <Tilt>
            <BrowserFrame caption={s.host} alt={t('showcase.preview.title', { name: s.name })}>
              <LiveFrame url={s.previewUrl} name={s.name} status={s.status} />
            </BrowserFrame>
          </Tilt>
          <div className="min-w-0">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em]" style={{ color: 'var(--org-gold)' }}>
              {draft ? t('showcase.home.howTitle') : t('showcase.site.stats.title')}
            </p>
            {draft ? (
              <DraftSteps current={s.hasPage ? 2 : 0} />
            ) : (
              <dl className="grid grid-cols-2 gap-3">
                <Stat label={t('showcase.site.stats.newEnquiries')} value={s.unreadLeads} />
                {sincePublish !== null && <Stat label={t('showcase.site.stats.daysPublished')} value={sincePublish} />}
                {freeLeft !== null && <Stat label={t('showcase.site.stats.freeDaysLeft')} value={freeLeft} />}
                <Stat label={t('showcase.site.stats.perMonth')} value={s.priceInr} format="inr" />
              </dl>
            )}
          </div>
        </div>
      </section>
    </Reveal>
  )
}
