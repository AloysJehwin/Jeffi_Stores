'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { isPlatformOwner } from '@/lib/auth/scopes'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import { badgeCls } from '@/components/admin/kit/tones'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

interface Props {
  admins: any[]
  currentAdminId: string
  scopeLabels: Record<string, string>
  /** By admin id, computed on the server (team-members certStatus). */
  certStatuses: Record<string, string>
}

function displayName(admin: any) {
  return admin.first_name && admin.last_name ? `${admin.first_name} ${admin.last_name}` : admin.username
}

export default function TeamMobileList({ admins, currentAdminId, scopeLabels, certStatuses }: Props) {
  const [selected, setSelected] = useState<any>(null)
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  // No mobile number abroad: its WhatsApp or SMS code reaches Indian numbers only (D11).
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  // Keyed by what certStatus() returns.
  const certLabels: Record<string, string> = {
    Active: t('team.certStatus.active'),
    'Pending Download': t('team.certStatus.pendingDownload'),
    Revoked: t('team.certStatus.revoked'),
    Expired: t('team.certStatus.expired'),
    'No Certificate': t('team.certStatus.noCertificate'),
  }
  // i18n-keys: admin.core.team.roles.*
  const roleName = (role: string) => {
    const key = `team.roles.${role.replace(/_(\w)/g, (_, c) => c.toUpperCase())}`
    return t.has(key) ? t(key) : role.replace('_', ' ')
  }

  return (
    <div className="divide-y divide-border-default">
      {admins.map(admin => {
        const scopes: string[] = admin.scopes || []
        const isSuper = isPlatformOwner(admin.role)
        return (
          <div key={admin.id} className="py-3 first:pt-0 last:pb-0">
            <MobileListCard ariaLabel={t('team.mobile.view', { name: displayName(admin) })} onTap={() => setSelected(admin)}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-secondary-500/10 flex items-center justify-center shrink-0">
                    <span className="text-xs font-bold text-foreground-secondary uppercase">
                      {(admin.first_name || admin.username)[0]}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p title={displayName(admin)} className="text-sm font-semibold text-foreground truncate">
                      {displayName(admin)}
                      {admin.id === currentAdminId && (
                        <span className="ml-1.5 text-xs font-normal text-accent-500">{t('team.you')}</span>
                      )}
                    </p>
                    <p className="text-xs text-foreground-muted capitalize">{roleName(admin.role)}</p>
                  </div>
                </div>
                <span className={`shrink-0 ${badgeCls(admin.is_active !== false ? 'green' : 'muted')}`}>
                  {admin.is_active !== false ? tc('status.active') : tc('status.inactive')}
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mt-2">
                {isSuper ? (
                  <span className={badgeCls('blue')}>{t('team.allAccess')}</span>
                ) : scopes.length > 0 ? (
                  <>
                    {scopes.slice(0, 4).map(scope => (
                      <span key={scope} className={badgeCls('muted')}>
                        {scopeLabels[scope] || scope}
                      </span>
                    ))}
                    {scopes.length > 4 && (
                      <span className={badgeCls('muted')}>+{scopes.length - 4}</span>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-foreground-muted">{t('team.noScopes')}</span>
                )}
              </div>
            </MobileListCard>
          </div>
        )
      })}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? displayName(selected) : undefined}
        subtitle={selected?.username}
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span className={badgeCls(selected.is_active !== false ? 'green' : 'muted')}>
                {selected.is_active !== false ? tc('status.active') : tc('status.inactive')}
              </span>
              <span className={`capitalize ${badgeCls('muted')}`}>{roleName(selected.role)}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div>
                <p className="text-xs text-foreground-muted">{t('team.columns.certificate')}</p>
                <p className="text-sm text-foreground font-medium">{certLabels[certStatuses[selected.id] ?? 'No Certificate']}</p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">2FA</p>
                <p className="text-sm text-foreground font-medium">{selected.mfa_enabled ? t('team.enabled') : t('team.disabled')}</p>
              </div>
              {india && (
              <div>
                <p className="text-xs text-foreground-muted">{t('team.columns.mobile')}</p>
                <p className="text-sm text-foreground font-medium">{selected.mobile_hint ?? t('team.notVerified')}</p>
              </div>
              )}
              <div>
                <p className="text-xs text-foreground-muted">{t('team.mobile.lastLogin')}</p>
                <p className="text-sm text-foreground font-medium">
                  {selected.last_login ? sf.date(selected.last_login, { day: 'numeric', month: 'numeric', year: 'numeric' }) : t('team.never')}
                </p>
              </div>
            </div>
            {((selected.certificates as any[]) || []).some(c => !c.is_revoked && new Date(c.expires_at) >= new Date()) && (
              <div className="border-t border-border-default pt-4">
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('team.certs.title')}</p>
                <ul className="space-y-1">
                  {(selected.certificates as any[])
                    .filter(c => !c.is_revoked && new Date(c.expires_at) >= new Date())
                    .map(c => (
                      <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate text-foreground">{c.label || t('team.certs.unnamed')}</span>
                        <span className="shrink-0 text-xs text-foreground-muted">
                          {c.downloaded_at ? t('team.certs.downloadedOn', { date: sf.date(c.downloaded_at, { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('team.certs.notDownloaded')}
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            <div className="border-t border-border-default pt-4">
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('team.columns.scopes')}</p>
              <div className="flex flex-wrap gap-1">
                {isPlatformOwner(selected.role) ? (
                  <span className={badgeCls('blue')}>{t('team.allAccess')}</span>
                ) : (selected.scopes || []).length > 0 ? (
                  (selected.scopes as string[]).map(s => (
                    <span key={s} className={badgeCls('muted')}>
                      {scopeLabels[s] || s}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-foreground-muted">{t('team.noScopes')}</span>
                )}
              </div>
            </div>
            <p className="text-xs text-foreground-muted border-t border-border-default pt-4">
              {t('team.mobile.largerScreen')}
            </p>
          </div>
        )}
      </MobileDetailSheet>
    </div>
  )
}
