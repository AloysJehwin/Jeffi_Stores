'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ExternalLink } from 'lucide-react'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LookIcon, LookNote, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { BrowserFrame } from '../../../BrowserFrame'
import { CountUp, Reveal, Zari } from '../../../_ui/motion'
import { LiveFrame, Tilt } from '../SitePreview'
import type { NextKind } from '../next-step'
import NextStep, { type NextStepProps } from './NextStep'

const DAY = 86_400_000
// Gold and white washes: opacity modifiers on the palette tokens emit no CSS.
const edge = 'rgb(201 162 78 / 0.35)'
const wash = 'rgb(255 255 255 / 0.07)'

/** A figure on the band. Drawn bottom up: what comes first in the markup sits lowest. */
function Stat({ label, value, format, sub }: { label: string; value: number; format?: 'inr'; sub?: ReactNode }) {
  const { look, attrs } = useOwnCard()
  // On the dark band a tint is a deeper wash of the colour, not the light card tint.
  const box: CSSProperties = look?.tint && look.color ? { borderColor: look.color, background: `color-mix(in srgb, ${look.color} 25%, transparent)` } : { borderColor: edge, background: wash }
  const cls = 'flex min-w-0 flex-col-reverse justify-end rounded-xl border p-3 sm:p-4'
  const inner = (
    <>
      {look?.after}
      {sub && !look?.hideSub && <p className="mt-0.5 break-words text-xs opacity-80">{sub}</p>}
      <p className="mt-1 break-words text-xs">
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </p>
      <p className={`font-display ${valueSize(look, 'text-2xl', 'text-xl', 'text-3xl')} font-black leading-none tabular-nums [overflow-wrap:anywhere]`} style={{ color: 'var(--org-gold)', ...valueStyle(look) }}>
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

/** The top of a site's page: the site as it looks (a click opens it) beside the one thing to do now, and its figures. */
export default function SiteHero({ s, kind, ...step }: { s: ShowcaseConsoleState; kind: NextKind } & Omit<NextStepProps, 's' | 'kind'>) {
  const t = useTranslations('controller.ecom')
  // Read after mounting, so the server and the browser draw the same first page.
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => setNow(Date.now()), [])
  const live = s.status === 'live'
  const sincePublish = now && live && s.publishedAt ? Math.max(0, Math.floor((now - Date.parse(s.publishedAt)) / DAY)) : null

  return (
    <Reveal>
      <section className="org-band-burgundy relative overflow-hidden rounded-2xl max-md:rounded-xl">
        <Zari />
        <div className="relative grid grid-cols-1 gap-6 max-md:gap-4 p-4 sm:p-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-center">
          <Tilt>
            <div className="group relative">
              <BrowserFrame corner="rounded-xl" caption={s.host} alt={t('showcase.preview.title', { name: s.name })}>
                {/* A phone sees the top of the site, so the next step below still fits the first screen. */}
                <div className="overflow-hidden max-md:max-h-36">
                  <LiveFrame url={s.previewUrl} name={s.name} status={s.status} />
                </div>
              </BrowserFrame>
              {live && (
                // A sibling over the frame, not around it: an iframe can't sit inside a link.
                <a
                  href={s.previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('showcase.next.openSite', { name: s.name })}
                  className="absolute inset-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:[outline-color:var(--org-gold)]"
                >
                  <span aria-hidden className="absolute bottom-3 end-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--org-band-text)] px-3 py-1.5 text-xs font-semibold text-[var(--org-band)] shadow-lg transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    {t('showcase.actions.openSite')} <ExternalLink className="h-3.5 w-3.5" />
                  </span>
                </a>
              )}
            </div>
          </Tilt>
          <div className="min-w-0">
            <NextStep s={s} kind={kind} {...step} />
            {s.status !== 'draft' && (
              <WidgetArea area="portal.showcase.site.kpis" className="mt-6 grid grid-cols-2 gap-3">
                <Stat key="new_enquiries" label={t('showcase.site.stats.newEnquiries')} value={s.unreadLeads} />
                {sincePublish !== null && <Stat key="days_published" label={t('showcase.site.stats.daysPublished')} value={sincePublish} />}
              </WidgetArea>
            )}
          </div>
        </div>
      </section>
    </Reveal>
  )
}
