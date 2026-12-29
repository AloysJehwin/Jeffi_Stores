'use client'

import { useTranslations } from 'next-intl'
import { STAFF_PRESETS, presetScopes } from '@/lib/auth/scope-presets'

/** Presets row above the scope grid; only scopes in `allowedKeys` are applied. */
export default function ScopePresets({ onApply, allowedKeys }: { onApply: (scopes: string[]) => void; allowedKeys?: string[] }) {
  const t = useTranslations('admin.core')
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-foreground-muted">{t('team.presets.label')}</span>
      {STAFF_PRESETS.map(p => (
        <button
          key={p.id}
          type="button"
          onClick={() => onApply(presetScopes(p, allowedKeys))}
          className="h-control rounded-lg border border-border-default bg-surface px-3 text-xs font-medium text-foreground hover:bg-surface-secondary"
        >
          {/* i18n-keys: admin.core.team.presets.* */}
          {t(`team.presets.${p.id}`)}
        </button>
      ))}
    </div>
  )
}
