'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ShieldOff } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { badgeCls } from '@/components/admin/kit/tones'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'

interface ServiceAccount {
  id: string
  name: string
  common_name: string
  allowed_scopes: string[] | null
  is_revoked: boolean
  created_at: string
  last_used_at: string | null
}

interface Props {
  accounts: ServiceAccount[]
  scopeLabels: Record<string, string>
  canWrite: boolean
}

const DMY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric' }

function relativeTime(date: string | null, t: ReturnType<typeof useTranslations>): string {
  if (!date) return t('serviceAccounts.never')
  const diff = Date.now() - new Date(date).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return t('serviceAccounts.ago.justNowLower')
  if (mins < 60) return t('serviceAccounts.ago.minutes', { count: mins })
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return t('serviceAccounts.ago.hours', { count: hrs })
  const days = Math.floor(hrs / 24)
  return t('serviceAccounts.ago.days', { count: days })
}

export default function ServiceAccountsMobileList({ accounts, scopeLabels, canWrite }: Props) {
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const region = useStoreConfig().region
  const storeTz = region?.timeZone || TIME_ZONE
  const tc = useTranslations('common')

  const [selected, setSelected] = useState<ServiceAccount | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function revoke(sa: ServiceAccount) {
    const confirmed = await showConfirm({
      title: t('serviceAccounts.revoke.title'),
      message: t('serviceAccounts.revoke.message', { name: sa.name }),
      confirmText: t('serviceAccounts.revoke.confirm'),
      cancelText: tc('actions.cancel'),
      type: 'danger',
    })
    if (!confirmed || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/service-accounts/${sa.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showToast(data.error || t('serviceAccounts.revoke.failed'), 'error')
        return
      }
      setSelected(null)
      showToast(t('serviceAccounts.revoke.done', { name: sa.name }), 'success')
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  function buildActions(sa: ServiceAccount): MobileAction[] {
    const actions: MobileAction[] = []
    if (canWrite && !sa.is_revoked) {
      actions.push({
        key: 'revoke',
        label: t('serviceAccounts.mobile.revokeAction'),
        icon: <ShieldOff className="w-4 h-4" />,
        danger: true,
        disabled: busy,
        onSelect: () => revoke(sa),
      })
    }
    return actions
  }

  return (
    <div className="divide-y divide-border-default">
      {accounts.map(sa => {
        const saScopes = sa.allowed_scopes || []
        return (
          <div key={sa.id} className="py-3 first:pt-0 last:pb-0">
            <MobileListCard accent={sa.is_revoked} ariaLabel={t('serviceAccounts.mobile.open', { name: sa.name })} onTap={() => setSelected(sa)}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div title={sa.name} className="text-sm font-semibold text-foreground truncate">{sa.name}</div>
                  <div title={sa.common_name} className="text-xs text-foreground-muted font-mono truncate mt-0.5">{sa.common_name}</div>
                </div>
                <span className={`flex-shrink-0 ${badgeCls(sa.is_revoked ? 'red' : 'green')}`}>
                  {sa.is_revoked ? t('serviceAccounts.revoked') : tc('status.active')}
                </span>
              </div>
              <div className="text-xs text-foreground-muted mt-2">
                {t('serviceAccounts.mobile.scopeCount', { count: saScopes.length })} ·{' '}
                {sa.last_used_at ? t('serviceAccounts.mobile.used', { ago: relativeTime(sa.last_used_at, t) }) : t('serviceAccounts.mobile.neverUsed')}
              </div>
            </MobileListCard>
          </div>
        )
      })}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle={selected?.common_name}
        footer={
          selected && canWrite && !selected.is_revoked ? (
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 rounded-lg transition-colors"
            >
              {t('serviceAccounts.columns.actions')}
            </button>
          ) : undefined
        }
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span className={badgeCls(selected.is_revoked ? 'red' : 'green')}>
                {selected.is_revoked ? t('serviceAccounts.revoked') : tc('status.active')}
              </span>
            </div>
            <div>
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">{t('serviceAccounts.columns.scopes')}</p>
              <div className="flex flex-wrap gap-1">
                {(selected.allowed_scopes || []).length > 0 ? (
                  (selected.allowed_scopes || []).map(s => (
                    <span key={s} className={badgeCls('muted')}>
                      {scopeLabels[s] || s}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-foreground-muted">{t('serviceAccounts.mobile.noScopes')}</span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
              <div>
                <p className="text-xs text-foreground-muted">{t('serviceAccounts.columns.created')}</p>
                <p className="text-sm text-foreground font-medium">
                  {formatDate(selected.created_at, locale, DMY, storeTz, region?.country)}
                </p>
              </div>
              <div>
                <p className="text-xs text-foreground-muted">{t('serviceAccounts.mobile.lastUsed')}</p>
                <p className="text-sm text-foreground font-medium">{relativeTime(selected.last_used_at, t)}</p>
              </div>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.name}
        actions={selected ? buildActions(selected) : []}
      />
    </div>
  )
}
