'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, Rocket } from 'lucide-react'
import { Zari } from '../../../_ui/motion'
import { alertCls, noteCls, primaryBtn } from '../../ui'
import { SHOWCASE_HOST_PREFIX, SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import type { ClientSite } from '@controller/lib/showcase-builder/site'
import Ltr from '@/components/ui/Ltr'

// Publishing: a draft goes live (its trial starts), a live site takes the studio's design changes. Details and
// content are live as soon as they are saved; the design waits for this.

export interface Published {
  site: ClientSite
  url: string
  first: boolean
}

export default function PublishPanel({
  site,
  ready,
  blocker,
  onPublished,
  siteUrl,
  billingHref,
  price,
}: {
  site: ClientSite | null
  /** The studio has a page to publish (or the site already has one). */
  ready: boolean
  /** Why it can't be published yet (the details step's problem), or null. */
  blocker: string | null
  onPublished: (p: Published) => void
  /** Where the site opens (lib/showcase/host showcaseUrl). */
  siteUrl?: string | null
  /** Where hosting is paid: the site's page by default. */
  billingHref?: string
  /** What a month costs after the free days, as the owner reads it. Only a draft names it: null elsewhere. */
  price: string | null
}) {
  const t = useTranslations('controller.ecom')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; code?: string; checkoutUrl?: string } | null>(null)
  const live = site?.status === 'live'
  const paused = site?.status === 'paused'

  async function publish() {
    if (!site) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/ecom/onboard/showcase/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId: site.id }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return setError({ message: data.error || t('showcase.publish.failed'), code: data.code, checkoutUrl: typeof data.checkoutUrl === 'string' ? data.checkoutUrl : undefined })
      onPublished({ site: data.site, url: data.url, first: !!data.first })
    } catch {
      setError({ message: t('showcase.publish.offline') })
    } finally {
      setBusy(false)
    }
  }

  const host = site ? `${SHOWCASE_HOST_PREFIX}${site.slug}.jeffistores.in` : null
  const offer = { days: SHOWCASE_TRIAL_DAYS, price: price ?? '', mono: (chunks: ReactNode) => <span className="break-all font-mono text-foreground">{chunks}</span> }
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6">
      <Zari className="absolute inset-x-0 top-0" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="org-sage inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
          <Rocket className="h-6 w-6 org-sage-text" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-display text-lg font-black text-foreground">{live ? t('showcase.publish.changesTitle') : paused ? t('showcase.site.nowPaused') : t('showcase.publish.liveTitle')}</h3>
          <p className="mt-0.5 text-sm text-foreground-secondary">
            {live
              ? t('showcase.publish.changesBody')
              : paused
                ? t('showcase.publish.pausedBody')
                : price && (host ? t.rich('showcase.publish.draftBody', { ...offer, address: host }) : t.rich('showcase.publish.draftBodyNoAddress', offer))}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:max-w-[16rem] sm:items-end">
          <button type="button" onClick={publish} disabled={busy || !site || !ready || !!blocker} className={`${primaryBtn} max-sm:w-full`} title={blocker ?? (ready ? undefined : t('showcase.publish.designFirst'))}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
            {live ? t('showcase.publish.changes') : paused ? t('showcase.publish.again') : t('showcase.publish.mySite')}
          </button>
          {(live || paused) && host && (
            <a href={siteUrl ?? `https://${host}`} target="_blank" rel="noopener noreferrer" className="ecom-focus inline-flex max-w-full items-center gap-1 text-xs font-medium text-foreground-secondary hover:text-foreground max-md:relative max-md:hit-44">
              <span className="min-w-0 break-all"><Ltr>{host}</Ltr></span> <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          )}
        </div>
      </div>
      {(blocker || !ready) && !error && <p className="mt-3 text-xs text-foreground-muted">{blocker ?? t('showcase.publish.designFirstAbove')}</p>}
      {error && (
        <p role="alert" className={`${noteCls} ${alertCls} mt-4 break-words`}>
          {error.message}
          {(error.code === 'payment_due' || error.code === 'checkout') && (
            <>
              {' '}
              <a href={error.checkoutUrl ?? billingHref ?? (site ? `/dashboard/showcase/${site.id}` : '/dashboard/showcase')} className="font-semibold underline">
                {error.checkoutUrl ? t('showcase.actions.approveAutopay') : t('showcase.actions.keepOnline')}
              </a>
            </>
          )}
        </p>
      )}
    </div>
  )
}
