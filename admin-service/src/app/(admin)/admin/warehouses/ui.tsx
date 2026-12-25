'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, type Tone } from '@/components/admin/kit'
import type { ProviderLocation } from '@/lib/warehouses/types'

export const btnSm =
  'inline-flex h-control items-center justify-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'
export const btnDangerSm =
  'inline-flex h-control items-center justify-center gap-1.5 rounded-lg border border-red-500/40 px-3 text-sm text-red-600 hover:bg-red-500/10 disabled:opacity-50 whitespace-nowrap dark:text-red-400'

/** A setting row: label and hint on the left, a switch on the right. */
export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p id={id} className="text-sm font-medium text-foreground">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-accent-500' : 'bg-neutral-300 dark:bg-neutral-600'}`}
      >
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-[22px] rtl:-translate-x-[22px]' : 'translate-x-0.5 rtl:-translate-x-0.5'}`} />
      </button>
    </div>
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
