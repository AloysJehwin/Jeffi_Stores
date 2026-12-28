'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { SHOWCASE_HOST_PREFIX, type ShowcaseStatus } from '@/lib/showcase/types'
import PageHeader from '../../../_components/PageHeader'
import DomainPurchase from '../../../DomainPurchase'
import CustomDomains from '../../../CustomDomains'
import { Reveal, Zari } from '../../../../_ui/motion'
import DomainSteps from './DomainSteps'
import Truncate from '../../Truncate'

const secondary =
  'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border border-border-default px-4 py-2 max-md:py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control'

function Address({ host }: { host: string }) {
  return (
    <a href={`https://${host}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 max-w-full items-center gap-1 max-md:relative max-md:hit-44 break-all font-mono text-foreground underline-offset-2 hover:underline">
      {host} <ExternalLink className="h-3.5 w-3.5 shrink-0" />
    </a>
  )
}

/** One Showcase's domain: where it answers now, then buying one (the store's flow) or connecting one the owner has. */
export default function DomainClient({
  siteId,
  slug,
  name,
  host,
  customDomain,
  status,
  workspace,
  tenantSlug,
}: {
  siteId: string
  slug: string
  name: string
  host: string
  customDomain: string | null
  status: ShowcaseStatus
  workspace: { id: string; slug: string } | null
  tenantSlug: string
}) {
  const t = useTranslations('controller.ecom')
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`
  return (
    <>
      <div className="break-words">
        <PageHeader
          eyebrow={t('showcase.domain.eyebrow')}
          title={name}
          description={t('showcase.domain.description', { host })}
          actions={
            <Link href={`/dashboard/showcase${query}`} className={secondary}>
              <ArrowLeft className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.sites')}</Truncate>
            </Link>
          }
        />
      </div>

      <div className="space-y-6 max-md:space-y-4">
        <Reveal>
          <section className="rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-8">
            <DomainSteps published={status !== 'draft'} connected={!!customDomain} live={status === 'live'} />
          </section>
        </Reveal>

        <Reveal delay={0.07}>
          <section className="overflow-hidden rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated text-sm">
            <Zari />
            <div className="p-5 max-md:p-4 sm:p-8">
              <h2 className="mb-3 text-base font-semibold text-foreground">{t('domains.contact.address')}</h2>
              {customDomain ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-lg">
                    {status === 'live' && <span aria-hidden className="ecom-live-dot" />}
                    <span className="text-foreground-secondary">{t('showcase.domain.liveOn')}</span> <Address host={customDomain} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                    {t('showcase.domain.stillReachable')} <Address host={host} />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-lg">
                  {status === 'live' && <span aria-hidden className="ecom-live-dot" />}
                  <span className="text-foreground-secondary">{t('showcase.domain.siteIsAt')}</span> <Address host={host} />
                </div>
              )}
              {status !== 'live' && (
                <p className="mt-4 rounded-2xl max-md:rounded-xl org-peach px-4 py-3 text-foreground">
                  {status === 'draft' ? t('showcase.domain.draftNote') : t('showcase.domain.pausedNote')}
                </p>
              )}
            </div>
          </section>
        </Reveal>

        {workspace ? (
          <>
            <DomainPurchase tenantId={workspace.id} tenantSlug={workspace.slug} siteId={siteId} />
            <CustomDomains tenantId={workspace.id} slug={`${SHOWCASE_HOST_PREFIX}${slug}`} maxDomains={1} siteId={siteId} />
          </>
        ) : (
          <section className="rounded-2xl max-md:rounded-xl border border-dashed border-border-default bg-surface-elevated p-6 max-md:p-4 text-sm text-foreground-secondary sm:p-8">
            {t('showcase.domain.publishFirst')}
          </section>
        )}
      </div>
    </>
  )
}
