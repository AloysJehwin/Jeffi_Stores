'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DispatchCampaignButton from '@/components/admin/DispatchCampaignButton'
import MailerRowActions from '@/components/admin/MailerRowActions'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DataTable, DraftLockBadge, StatusBadge, type DataCol, type StatusMap, type LoadPage } from '@/components/admin/kit'
import type { DraftLockView } from '@/lib/client/draft-lock-client'
import MailerMobileList from './MailerMobileList'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

export interface Campaign {
  id: string
  title: string
  template_key: string
  channels?: Record<string, { slug: string }> | null
  subject: string
  audience_type: string
  recipient_count: number | null
  status: string
  scheduled_at: string | null
  sent_at: string | null
  created_at: string
  error?: string | null
  /** Draft lock, on rows a later page brought in (the first page's come in `locks`). */
  lock?: MailerLocks[string]
}

/** Open draft locks by campaign id, for the owner badge. */
export type MailerLocks = Record<string, Pick<DraftLockView, 'ownerId' | 'ownerName' | 'lastActiveAt'>>

type T = ReturnType<typeof useTranslations>

export const messageStatus = (t: T): StatusMap => ({
  draft: { label: t('messaging.status.draft'), tone: 'muted' },
  scheduled: { label: t('messaging.status.scheduled'), tone: 'blue' },
  sending: { label: t('messaging.status.sending'), tone: 'amber' },
  sent: { label: t('messaging.status.sent'), tone: 'green' },
  failed: { label: t('messaging.status.failed'), tone: 'red' },
})

export const channelLabel = (
  c: { template_key: string; channels?: Record<string, { slug?: string; title?: string }> | null },
  labels: Record<string, string>,
  t: T
) =>
  c.template_key === 'library'
    ? Object.entries(c.channels ?? {})
        .map(([k, v]) =>
          k === 'push'
            ? t('messaging.channelSummary.push', { title: v.title || '—' })
            : t('messaging.channelSummary.item', {
                channel: t(`messaging.channels.${k === 'sms' || k === 'whatsapp' ? k : 'email'}`),
                template: v.slug || t('messaging.channelSummary.writtenHere'),
              })
        )
        .join(' · ') || t('messaging.channelSummary.none')
    : labels[c.template_key] || c.template_key

export default function MessagingTable({
  campaigns,
  total,
  page,
  pageSize,
  loadPage,
  search,
  host,
  currentListUrl,
  templateLabels,
  statusStyles,
  locks = {},
  meId = null,
}: {
  campaigns: Campaign[]
  total: number
  page: number
  pageSize: number
  loadPage?: LoadPage<Campaign>
  search: string
  host: string
  currentListUrl: string
  templateLabels: Record<string, string>
  statusStyles: Record<string, string>
  locks?: MailerLocks
  meId?: string | null
}) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const canWrite = useCanWrite('mailer:write')
  const ist = (d: string) => sf.date(d, { dateStyle: 'medium', timeStyle: 'short' })
  // i18n-keys: admin.marketing.messaging.audienceCode.*
  const audienceLabel = (a: string) => (t.has(`messaging.audienceCode.${a}`) ? t(`messaging.audienceCode.${a}`) : a.replace('_', ' '))
  const lockOf = (c: Campaign) => locks[c.id] ?? c.lock
  const viewHref = (c: Campaign) =>
    ap(`/admin/marketing/messaging/${c.id}/view?back=${encodeURIComponent(currentListUrl)}`, host)
  // Clone every param so advancing page keeps tab/filters; otherwise the parent Suspense re-keys.
  const sp = useSearchParams()
  const pageHref = (p: number) => {
    const qs = new URLSearchParams(sp.toString())
    if (p > 1) qs.set('page', String(p))
    else qs.delete('page')
    const s = qs.toString()
    return ap(`/admin/marketing/messaging${s ? `?${s}` : ''}`, host)
  }

  const cols: DataCol<Campaign>[] = [
    {
      key: 'title',
      label: t('messaging.columns.title'),
      sortParam: 'title',
      render: c => (
        <div className="min-w-0">
          <Link
            href={c.status === 'draft' && canWrite ? ap(`/admin/marketing/messaging/new?draftId=${c.id}`, host) : viewHref(c)}
            title={c.title}
            className="block max-w-[200px] truncate font-medium text-foreground transition-colors hover:text-accent-500"
          >
            {c.title}
          </Link>
          <p className="max-w-[200px] truncate text-xs text-foreground-muted" title={c.subject}>{c.subject}</p>
        </div>
      ),
    },
    {
      key: 'template',
      label: t('messaging.columns.template'),
      sortParam: 'template',
      render: c => <span title={channelLabel(c, templateLabels, t)} className="block max-w-[220px] truncate text-foreground-secondary">{channelLabel(c, templateLabels, t)}</span>,
    },
    {
      key: 'audience',
      label: t('messaging.columns.audience'),
      sortParam: 'audience',
      hideBelow: 'lg',
      render: c => <span className="capitalize text-foreground-secondary">{audienceLabel(c.audience_type)}</span>,
    },
    {
      key: 'recipients',
      label: t('messaging.columns.recipients'),
      num: true,
      sortParam: 'recipients',
      render: c => <span className="text-foreground-secondary">{c.recipient_count ?? '—'}</span>,
    },
    {
      key: 'status',
      label: t('messaging.columns.status'),
      sortParam: 'status',
      render: c => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={c.status} map={messageStatus(t)} title={c.error ?? undefined} />
          <DraftLockBadge lock={lockOf(c)} mine={!!meId && lockOf(c)?.ownerId === meId} />
        </div>
      ),
    },
    {
      key: 'date',
      label: t('messaging.columns.date'),
      sortParam: 'date',
      sortType: 'date',
      hideBelow: 'lg',
      render: c => (
        <span className="whitespace-nowrap text-xs text-foreground-secondary">
          {c.status === 'scheduled' && c.scheduled_at
            ? t('messaging.table.scheduledAt', { date: ist(c.scheduled_at) })
            : c.sent_at
              ? ist(c.sent_at)
              : sf.date(c.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' })}
        </span>
      ),
    },
    {
      key: 'actions',
      label: <span className="sr-only">{t('messaging.columns.actions')}</span>,
      render: c => (
        <div className="flex items-center justify-end gap-3" onClick={e => e.stopPropagation()}>
          {(c.status === 'draft' || c.status === 'scheduled') && (
            <DispatchCampaignButton message={c} />
          )}
          <MailerRowActions id={c.id} title={c.title} viewHref={viewHref(c)} canDelete={c.status !== 'sending'} />
        </div>
      ),
    },
  ]

  return (
    <DataTable<Campaign>
      mode="server"
      loadPage={loadPage}
      rows={campaigns}
      cols={cols}
      rowKey={c => c.id}
      exportKey="messaging"
      ownColumns={{ list: 'messaging' }}
      cardHead={{ title: 'title', status: 'status' }}
      total={total}
      page={page}
      pageSize={pageSize}
      pageHref={pageHref}
      mobile={rows => (
        <MailerMobileList
          campaigns={rows}
          templateLabels={templateLabels}
          statusStyles={statusStyles}
          currentListUrl={currentListUrl}
          host={host}
          locks={{ ...locks, ...Object.fromEntries(rows.flatMap(r => (r.lock ? [[r.id, r.lock]] : []))) }}
          meId={meId}
        />
      )}
      empty={{
        title: t('messaging.table.empty'),
        actionNode: canWrite ? (
          <span className="hidden md:contents">
            <Link href={ap('/admin/marketing/messaging/new', host)} className="text-sm text-accent-500 hover:underline">
              {t('messaging.table.createFirst')}
            </Link>
          </span>
        ) : undefined,
      }}
    />
  )
}
