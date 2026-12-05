'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { SHOWCASE_HOST_PREFIX, type ShowcaseStatus } from '@/lib/showcase/types'
import PageHeader from '../../../_components/PageHeader'
import DomainPurchase from '../../../DomainPurchase'
import CustomDomains from '../../../CustomDomains'

const secondary =
  'inline-flex items-center justify-center gap-1.5 rounded-full border border-border-default px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary'

function Address({ host }: { host: string }) {
  return (
    <a href={`https://${host}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-foreground underline-offset-2 hover:underline">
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
      <PageHeader
        eyebrow={t('showcase.domain.eyebrow')}
        title={name}
        description={t('showcase.domain.description', { host })}
        actions={
          <Link href={`/dashboard/showcase${query}`} className={secondary}>
            <ArrowLeft className="h-4 w-4" /> {t('showcase.actions.sites')}
          </Link>
        }
      />

      <div className="space-y-6">
        <section className="rounded-2xl border border-border-default bg-surface-elevated p-6 text-sm">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('domains.contact.address')}</h2>
          {customDomain ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-foreground-secondary">{t('showcase.domain.liveOn')}</span> <Address host={customDomain} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                {t('showcase.domain.stillReachable')} <Address host={host} />
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-foreground-secondary">{t('showcase.domain.siteIsAt')}</span> <Address host={host} />
            </div>
          )}
          {status !== 'live' && (
            <p className="mt-3 rounded-xl org-peach px-4 py-3 text-foreground">
              {status === 'draft' ? t('showcase.domain.draftNote') : t('showcase.domain.pausedNote')}
            </p>
          )}
        </section>

        {workspace ? (
          <>
            <DomainPurchase tenantId={workspace.id} tenantSlug={workspace.slug} siteId={siteId} />
            <CustomDomains tenantId={workspace.id} slug={`${SHOWCASE_HOST_PREFIX}${slug}`} maxDomains={1} siteId={siteId} />
          </>
        ) : (
          <section className="rounded-2xl border border-border-default bg-surface-elevated p-6 text-sm text-foreground-secondary">
            {t('showcase.domain.publishFirst')}
          </section>
        )}
      </div>
    </>
  )
}
