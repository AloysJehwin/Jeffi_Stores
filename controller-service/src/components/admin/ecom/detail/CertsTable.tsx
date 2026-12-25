'use client'

import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Badge, DataTable, useActionToast, type DataCol } from '@/components/admin/kit'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import type { AdminCertRow } from '@/lib/tenancy/tenant-ca'
import { dateIN } from '../cells'

const daysUntil = (when: string) => Math.floor((new Date(when).getTime() - Date.now()) / 86_400_000)

function Expiry({ at }: { at: string }) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const d = daysUntil(at)
  const cls = d < 0 ? 'text-red-600 dark:text-red-400' : d < 30 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
  return (
    <span className={cls}>
      {dateIN(at, locale)}
      <span className="text-xs ms-1.5">{d < 0 ? t('tenantDetail.certs.expiredAgo', { days: -d }) : t('tenantDetail.certs.daysLeft', { days: d })}</span>
    </span>
  )
}

function State({ c }: { c: AdminCertRow }) {
  const t = useTranslations('controller.console')
  if (c.revoked_at) {
    return (
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <Badge tone="red">{t('tenantDetail.certs.revoked')}</Badge>
        {c.revoked_by && <span className="ms-1.5 text-xs text-foreground-muted">{t('tenantDetail.certs.revokedBy', { name: c.revoked_by })}</span>}
      </span>
    )
  }
  if (new Date(c.expires_at) <= new Date()) return <Badge>{t('tenantDetail.certs.expired')}</Badge>
  return <Badge tone="green">{t('tenantDetail.certs.active')}</Badge>
}

const Holder = ({ c }: { c: AdminCertRow }) => (
  <div className="min-w-0">
    <div className="text-foreground break-all">{c.common_name}</div>
    {c.issued_to && c.issued_to !== c.common_name && <div className="text-xs text-foreground-muted break-all">{c.issued_to}</div>}
  </div>
)

/** Admin client certificates for the store's mTLS admin host; an active one can be revoked. */
export default function CertsTable({ tenantId, certs }: { tenantId: string; certs: AdminCertRow[] }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const cols: DataCol<AdminCertRow>[] = [
    { key: 'holder', label: t('tenantDetail.certs.holder'), sort: c => c.common_name, render: c => <Holder c={c} /> },
    { key: 'serial', label: t('tenantDetail.certs.serial'), hideBelow: 'lg', sort: c => c.serial, render: c => <span className="font-mono text-xs">{c.serial.slice(0, 16)}…</span> },
    { key: 'issued', label: t('tenantDetail.certs.issued'), sortType: 'date', sort: c => new Date(c.issued_at).getTime(), render: c => <span className="text-xs text-foreground-muted">{dateIN(c.issued_at, locale)}</span> },
    { key: 'expires', label: t('tenantDetail.certs.expires'), sortType: 'date', sort: c => new Date(c.expires_at).getTime(), render: c => <span className="text-xs"><Expiry at={c.expires_at} /></span> },
    { key: 'state', label: t('tenantDetail.certs.state'), sort: c => (c.revoked_at ? 2 : new Date(c.expires_at) <= new Date() ? 1 : 0), render: c => <State c={c} /> },
  ]

  const revoke = async (c: AdminCertRow) => {
    const res = await fetch(`/api/admin/ecom/${tenantId}/certs/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial: c.serial }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.certs.revokeFailed'))
    toast.success(data?.alreadyRevoked ? t('tenantDetail.certs.alreadyRevoked') : t('tenantDetail.certs.revokedToast', { name: c.common_name }))
    router.refresh()
  }

  const actions = (c: AdminCertRow): RowAction[] => [
    {
      key: 'revoke',
      kind: 'revoke',
      onSelect: () => revoke(c),
      hidden: !!c.revoked_at || new Date(c.expires_at) <= new Date(),
      confirm: {
        title: t('tenantDetail.certs.revokeTitle', { name: c.common_name }),
        message: t('tenantDetail.certs.revokeMessage'),
        confirmLabel: t('tenantDetail.certs.revoke'),
        variant: 'danger',
      },
    },
  ]

  return (
    <DataTable
      sortNs="certs"
      rows={certs}
      cols={cols}
      rowKey={c => c.id}
      rowActions={actions}
      noun={t('tenantDetail.certs.noun')}
      paged
      empty={t('tenantDetail.certs.empty')}
      bare
      mobileCard={c => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1.5 min-w-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 text-sm">
              <Holder c={c} />
            </div>
            <RowActions actions={actions(c)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-foreground-muted">
            <span>{t('tenantDetail.certs.issuedOn', { date: dateIN(c.issued_at, locale) })}</span>
            <State c={c} />
          </div>
          <div className="text-xs">
            {t.rich('tenantDetail.certs.expiresOn', { expiry: () => <Expiry at={c.expires_at} /> })}
          </div>
          <div className="font-mono text-[11px] text-foreground-muted break-all">{c.serial}</div>
        </div>
      )}
    />
  )
}
