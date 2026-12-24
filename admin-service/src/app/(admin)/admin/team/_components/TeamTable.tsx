'use client'

import { useTranslations } from 'next-intl'
import AdminUserActions from '@/components/admin/AdminUserActions'
import { isPlatformOwner } from '@/lib/auth/scopes'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { badgeCls } from '@/components/admin/kit/tones'
import TeamMobileList from './TeamMobileList'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

const name = (a: any) => (a.first_name && a.last_name ? `${a.first_name} ${a.last_name}` : a.username)
// One certificate per device: the live ones (newest first, as the server orders them).
const liveCerts = (a: any) => ((a.certificates as any[]) || []).filter(c => !c.is_revoked && new Date(c.expires_at) >= new Date())

/** Members table of the Team tab; cert statuses are computed on the server and passed by id. */
export default function TeamTable({
  admins,
  currentAdminId,
  allowedScopeKeys,
  scopeLabels,
  certStatuses,
}: {
  admins: any[]
  currentAdminId: string
  allowedScopeKeys?: string[]
  scopeLabels: Record<string, string>
  certStatuses: Record<string, string>
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  // Keyed by the status codes the server sends.
  const certMap: StatusMap = {
    Active: { label: t('team.certStatus.active'), tone: 'green' },
    'Pending Download': { label: t('team.certStatus.pendingDownload'), tone: 'amber' },
    Revoked: { label: t('team.certStatus.revoked'), tone: 'red' },
    Expired: { label: t('team.certStatus.expired'), tone: 'red' },
    'No Certificate': { label: t('team.certStatus.noCertificate'), tone: 'muted' },
  }
  // i18n-keys: admin.core.team.roles.*
  const roleName = (role: string) => {
    const key = `team.roles.${role.replace(/_(\w)/g, (_, c) => c.toUpperCase())}`
    return t.has(key) ? t(key) : role.replace('_', ' ')
  }
  const sf = useStoreFormatters()
  // A mobile number is verified by a WhatsApp or SMS code, which reach Indian numbers only (D11): no column abroad.
  const india = useStoreIsIndia()
  const cols: DataCol<any>[] = [
    {
      key: 'member',
      label: t('team.columns.member'),
      sort: a => name(a).toLowerCase(),
      render: a => (
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full bg-surface-secondary flex items-center justify-center shrink-0">
            <span className="text-xs font-bold text-foreground-secondary uppercase">{(a.first_name || a.username)[0]}</span>
          </div>
          <p title={name(a)} className="min-w-0 max-w-[220px] truncate font-medium text-foreground">
            {name(a)}
            {a.id === currentAdminId && <span className="ml-1 text-xs font-normal text-accent-500">{t('team.you')}</span>}
          </p>
        </div>
      ),
    },
    { key: 'role', label: t('team.columns.role'), sort: a => a.role, render: a => <span className="text-xs text-foreground-secondary capitalize">{roleName(a.role)}</span> },
    {
      key: 'scopes',
      label: t('team.columns.scopes'),
      sortType: 'number',
      sort: a => (isPlatformOwner(a.role) ? Infinity : (a.scopes || []).length),
      className: 'max-w-[260px]',
      render: a => {
        const scopes: string[] = a.scopes || []
        const visible = scopes.slice(0, 3)
        const overflow = scopes.length - visible.length
        if (isPlatformOwner(a.role)) return <span className={badgeCls('blue')}>{t('team.all')}</span>
        if (!scopes.length) return <span className="text-xs text-foreground-muted">{t('team.none')}</span>
        return (
          <div className="flex flex-wrap items-center gap-1">
            {visible.map(s => (
              <span key={s} className={badgeCls('muted')}>
                {scopeLabels[s] || s}
              </span>
            ))}
            {overflow > 0 && <span className={badgeCls('muted')}>+{overflow}</span>}
          </div>
        )
      },
    },
    { key: 'status', label: t('team.columns.status'), sort: a => (a.is_active !== false ? 0 : 1), render: a => <StatusBadge status={a.is_active !== false ? 'true' : 'false'} map={{ true: { label: tc('status.active'), tone: 'green' }, false: { label: tc('status.inactive'), tone: 'muted' } }} /> },
    { key: 'mfa', label: '2FA', sort: a => (a.mfa_enabled ? 0 : 1), render: a => <span className={badgeCls(a.mfa_enabled ? 'green' : 'amber')}>{a.mfa_enabled ? t('team.on') : t('team.off')}</span> },
    { key: 'mobile', label: t('team.columns.mobile'), sort: a => a.mobile_hint ?? '~', hideBelow: 'lg', render: a => <span className="text-xs text-foreground-secondary whitespace-nowrap">{a.mobile_hint ?? '—'}</span> },
    {
      key: 'cert',
      label: t('team.columns.certificate'),
      sort: a => certStatuses[a.id] ?? 'No Certificate',
      render: a => {
        const live = liveCerts(a).length
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <StatusBadge status={certStatuses[a.id] ?? 'No Certificate'} map={certMap} />
            {live > 1 && <span className="text-xs text-foreground-muted">{t('team.certs.devices', { count: live })}</span>}
          </div>
        )
      },
    },
    {
      key: 'expiry',
      label: t('team.columns.expiry'),
      sortType: 'date',
      sort: a => {
        const cert = liveCerts(a)[0]
        return cert ? new Date(cert.expires_at).getTime() : 0
      },
      hideBelow: 'xl',
      render: a => {
        const cert = liveCerts(a)[0]
        return <span className="text-xs text-foreground-secondary whitespace-nowrap">{cert ? sf.date(cert.expires_at, { day: 'numeric', month: 'numeric', year: 'numeric' }) : '—'}</span>
      },
    },
    {
      key: 'login',
      label: t('team.columns.lastLogin'),
      sortType: 'date',
      sort: a => (a.last_login ? new Date(a.last_login).getTime() : 0),
      hideBelow: 'lg',
      render: a => (
        <span className="text-xs text-foreground-secondary whitespace-nowrap">
          {a.last_login
            ? sf.date(a.last_login, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : t('team.never')}
        </span>
      ),
    },
    {
      key: 'actions',
      label: <span className="sr-only">{t('team.columns.actions')}</span>,
      render: a => (
        <div className="flex items-center justify-end">
          <AdminUserActions admin={a} currentAdminId={currentAdminId} allowedScopeKeys={allowedScopeKeys} />
        </div>
      ),
    },
  ]

  return (
    <DataTable
      rows={admins}
      cols={india ? cols : cols.filter(c => c.key !== 'mobile')}
      rowKey={a => String(a.id)}
      exportKey="team.members"
      paged
      noun={t('team.noun')}
      empty={t('team.empty')}
      mobile={rows => <TeamMobileList admins={rows} currentAdminId={currentAdminId} scopeLabels={scopeLabels} certStatuses={certStatuses} />}
      bare
    />
  )
}
