'use client'

import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import ServiceAccountRowActions from '@/components/admin/ServiceAccountRowActions'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { badgeCls } from '@/components/admin/kit/tones'
import ServiceAccountsMobileList from './ServiceAccountsMobileList'

const DMY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric' }
const DMYHMS: Intl.DateTimeFormatOptions = { ...DMY, hour: 'numeric', minute: '2-digit', second: '2-digit' }

function relativeTime(date: string | null, t: ReturnType<typeof useTranslations>, locale: string, timeZone: string, country?: string): string {
  if (!date) return '—'
  const diff = Date.now() - new Date(date).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return t('serviceAccounts.ago.justNow')
  if (mins < 60) return t('serviceAccounts.ago.minutes', { count: mins })
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return t('serviceAccounts.ago.hours', { count: hrs })
  const days = Math.floor(hrs / 24)
  if (days < 30) return t('serviceAccounts.ago.days', { count: days })
  return formatDate(date, locale, DMY, timeZone, country)
}

export default function ServiceAccountsTable({ accounts, scopeLabels, canWrite }: { accounts: any[]; scopeLabels: Record<string, string>; canWrite: boolean }) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const region = useStoreConfig().region
  const storeTz = region?.timeZone || TIME_ZONE
  const tc = useTranslations('common')
  const cols: DataCol<any>[] = [
    { key: 'name', label: t('serviceAccounts.columns.account'), sort: sa => String(sa.name).toLowerCase(), render: sa => <span className="block max-w-[220px] truncate font-medium text-foreground" title={sa.name}>{sa.name}</span> },
    { key: 'cn', label: t('serviceAccounts.columns.certCn'), sort: sa => String(sa.common_name ?? ''), hideBelow: 'lg', render: sa => <span className="block max-w-[220px] truncate font-mono text-xs text-foreground-muted" title={sa.common_name}>{sa.common_name}</span> },
    {
      key: 'scopes',
      label: t('serviceAccounts.columns.scopes'),
      sortType: 'number',
      sort: sa => (sa.allowed_scopes || []).length,
      render: sa => {
        const s: string[] = sa.allowed_scopes || []
        if (!s.length) return <span className="text-xs text-foreground-muted">{t('serviceAccounts.none')}</span>
        const visible = s.slice(0, 3)
        return (
          <div className="flex flex-wrap gap-1">
            {visible.map(k => (
              <span key={k} className={badgeCls(k.endsWith(':write') ? 'amber' : 'muted')}>
                {scopeLabels[k] || k}
              </span>
            ))}
            {s.length > visible.length && <span className={badgeCls('muted')}>+{s.length - visible.length}</span>}
          </div>
        )
      },
    },
    { key: 'status', label: t('serviceAccounts.columns.status'), sort: sa => (sa.is_revoked ? 1 : 0), render: sa => <span className={badgeCls(sa.is_revoked ? 'red' : 'green')}>{sa.is_revoked ? t('serviceAccounts.revoked') : tc('status.active')}</span> },
    { key: 'created', label: t('serviceAccounts.columns.created'), sortParam: 'created_at', sortType: 'date', sort: sa => new Date(sa.created_at).getTime(), render: sa => <span className="text-xs text-foreground-secondary">{formatDate(sa.created_at, locale, DMY, storeTz, region?.country)}</span> },
    {
      key: 'used',
      label: t('serviceAccounts.columns.lastUsed'),
      sortParam: 'last_used',
      sortType: 'date',
      sort: sa => (sa.last_used_at ? new Date(sa.last_used_at).getTime() : 0),
      render: sa =>
        sa.last_used_at ? (
          <span className="text-xs text-foreground-secondary" title={formatDate(sa.last_used_at, locale, DMYHMS, storeTz, region?.country)}>
            {relativeTime(sa.last_used_at, t, locale, storeTz, region?.country)}
          </span>
        ) : (
          <span className="text-xs italic text-foreground-muted">{t('serviceAccounts.never')}</span>
        ),
    },
  ]
  if (canWrite)
    cols.push({
      key: 'actions',
      label: <span className="sr-only">{t('serviceAccounts.columns.actions')}</span>,
      render: sa =>
        !sa.is_revoked ? (
          <div className="flex justify-end">
            <ServiceAccountRowActions id={sa.id} name={sa.name} />
          </div>
        ) : null,
    })

  return (
    <DataTable
      rows={accounts}
      cols={cols}
      rowKey={sa => String(sa.id)}
      exportKey="service-accounts.list"
      paged
      mobile={rows => (
        <div className="p-4">
          <ServiceAccountsMobileList accounts={rows as any} scopeLabels={scopeLabels} canWrite={canWrite} />
        </div>
      )}
      bare
    />
  )
}
