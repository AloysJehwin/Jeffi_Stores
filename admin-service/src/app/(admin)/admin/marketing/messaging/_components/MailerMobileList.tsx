'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye, Send, Trash2 } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { DraftLockBadge } from '@/components/admin/kit'
import type { MailerLocks } from './MessagingTable'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface Campaign {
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
}

interface Props {
  campaigns: Campaign[]
  templateLabels: Record<string, string>
  statusStyles: Record<string, string>
  currentListUrl: string
  host?: string
  locks?: MailerLocks
  meId?: string | null
}

type T = ReturnType<typeof useTranslations>

const channelLabel = (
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

function dateText(c: Campaign, sf: Formatters, t: T): string {
  const ist = (d: string) => sf.date(d, { dateStyle: 'medium', timeStyle: 'short' })
  if (c.status === 'scheduled' && c.scheduled_at) return t('messaging.table.scheduledAt', { date: ist(c.scheduled_at) })
  if (c.sent_at) return ist(c.sent_at)
  return sf.date(c.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' })
}

export default function MailerMobileList({ campaigns, templateLabels, statusStyles, currentListUrl, host, locks = {}, meId = null }: Props) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  // i18n-keys: admin.marketing.messaging.audienceCode.*
  const audienceLabel = (a: string) => (t.has(`messaging.audienceCode.${a}`) ? t(`messaging.audienceCode.${a}`) : a.replace('_', ' '))
  const router = useRouter()
  const confirm = useConfirm()
  const { showToast } = useToast()
  const canWrite = useCanWrite('mailer:write')

  const [selected, setSelected] = useState<Campaign | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const viewUrl = (c: Campaign) =>
    ap(
      c.status === 'draft' && canWrite
        ? `/admin/marketing/messaging/new?draftId=${c.id}`
        : `/admin/marketing/messaging/${c.id}/view?back=${encodeURIComponent(currentListUrl)}`,
      host
    )

  async function dispatch(c: Campaign) {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/mailer/${c.id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dispatchNow: true }),
      })
      if (!res.ok) return showToast((await res.json().catch(() => ({}))).error || t('messaging.mobile.sendError'), 'error')
      setSelected(null)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function remove(c: Campaign) {
    const ok = await confirm({
      title: t('messaging.mobile.deleteTitle'),
      message: t('messaging.mobile.deleteMessage', { title: c.title }),
      confirmLabel: tc('actions.delete'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/mailer/${c.id}`, { method: 'DELETE' })
      if (!res.ok) return showToast((await res.json().catch(() => ({}))).error || t('messaging.mobile.deleteError'), 'error')
      setSelected(null)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  function buildActions(c: Campaign): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: c.status === 'draft' ? t('messaging.mobile.resumeDraft') : t('messaging.mobile.viewCampaign'),
        icon: <Eye className="w-4 h-4" />,
        onSelect: () => router.push(viewUrl(c)),
      },
    ]
    if (canWrite && (c.status === 'draft' || c.status === 'scheduled')) {
      actions.push({
        key: 'dispatch',
        label: t('messaging.mobile.dispatchNow'),
        icon: <Send className="w-4 h-4" />,
        disabled: busy,
        onSelect: () => dispatch(c),
      })
    }
    if (canWrite && c.status !== 'sending') {
      actions.push({
        key: 'delete',
        label: t('messaging.mobile.deleteCampaign'),
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => remove(c),
      })
    }
    return actions
  }

  const statusBadge = (status: string) => (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium shrink-0 capitalize ${statusStyles[status] || 'bg-surface-secondary text-foreground-muted'}`}
    >
      {/* i18n-keys: admin.marketing.messaging.status.* */}
      {t.has(`messaging.status.${status}`) ? t(`messaging.status.${status}`) : status}
    </span>
  )

  return (
    <div className="space-y-3">
      {campaigns.map(c => (
        <MobileListCard key={c.id} ariaLabel={t('messaging.mobile.open', { title: c.title })} onTap={() => setSelected(c)}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-foreground truncate" title={c.title}>{c.title}</p>
              <p className="text-xs text-foreground-muted truncate" title={c.subject}>{c.subject}</p>
            </div>
            {statusBadge(c.status)}
          </div>
          <p className="text-xs text-foreground-muted mt-2 break-words">
            {channelLabel(c, templateLabels, t)} · {audienceLabel(c.audience_type)}
          </p>
          {c.recipient_count != null && (
            <p className="text-xs text-foreground-muted mt-0.5">{t('messaging.mobile.recipients', { count: c.recipient_count })}</p>
          )}
          {locks[c.id] && (
            <div className="mt-1.5">
              <DraftLockBadge lock={locks[c.id]} mine={!!meId && locks[c.id].ownerId === meId} />
            </div>
          )}
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.title}
        subtitle={selected?.subject}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
          >
            {t('messaging.columns.actions')}
          </button>
        }
      >
        {selected && (
          <dl className="px-5 py-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-foreground-muted">{t('messaging.columns.status')}</dt>
              <dd>{statusBadge(selected.status)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-foreground-muted">{t('messaging.columns.template')}</dt>
              <dd className="min-w-0 text-foreground text-right break-words">{channelLabel(selected, templateLabels, t)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-foreground-muted">{t('messaging.columns.audience')}</dt>
              <dd className="text-foreground text-right capitalize">{audienceLabel(selected.audience_type)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-foreground-muted">{t('messaging.columns.recipients')}</dt>
              <dd className="text-foreground text-right">{selected.recipient_count ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-foreground-muted">{t('messaging.columns.date')}</dt>
              <dd className="text-foreground text-right">{dateText(selected, sf, t)}</dd>
            </div>
          </dl>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.title}
        actions={selected ? buildActions(selected) : []}
      />
    </div>
  )
}
