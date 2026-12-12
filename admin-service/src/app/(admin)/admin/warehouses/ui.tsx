'use client'

import { useTranslations } from 'next-intl'
import { Badge, type Tone } from '@/components/admin/kit'
import type { ProviderLocation } from '@/lib/warehouses/types'

export const btnSm =
  'inline-flex h-control items-center justify-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'
export const btnDangerSm =
  'inline-flex h-control items-center justify-center gap-1.5 rounded-lg border border-red-500/40 px-3 text-sm text-red-600 hover:bg-red-500/10 disabled:opacity-50 whitespace-nowrap dark:text-red-400'

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="flex min-h-control cursor-pointer items-center gap-2.5 text-sm text-foreground">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="h-4 w-4 rounded border-border-default accent-accent-500" />
      <span>{label}</span>
    </label>
  )
}

const TONE: Record<ProviderLocation['status'], Tone> = { synced: 'green', failed: 'red', pending: 'amber', deactivated: 'muted' }

/** One pill per provider; the last error shows on hover. */
export function SyncPills({ providers }: { providers: ProviderLocation[] }) {
  const t = useTranslations('admin.warehouses')
  if (!providers.length) return <span className="text-xs text-foreground-muted">{t('sync.none')}</span>
  return (
    <div className="flex flex-wrap gap-1.5">
      {providers.map(p => (
        <span key={p.id} title={p.last_error ?? p.remote_name ?? undefined}>
          <Badge tone={TONE[p.status]}>
            {t(`provider.${p.provider}`)}: {t(`sync.${p.status}`)}
          </Badge>
        </span>
      ))}
    </div>
  )
}
