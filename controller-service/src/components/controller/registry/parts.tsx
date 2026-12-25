'use client'

import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Check, CircleAlert, CircleHelp } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import type { RegistryProviderView } from '@controller/lib/provider-registry/model'

// A registry row's last test and its keys' state. Only env var names ever reach the page.

export function HealthBadge({ provider: p }: { provider: RegistryProviderView }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const at = p.health.checkedAt ? f.dateTime(p.health.checkedAt) : ''
  const title = [p.health.detail, at].filter(Boolean).join(' · ') || undefined
  if (p.health.status === 'ok') return <span title={title}><Badge tone="green">{t('providers.registry.health.ok')}</Badge></span>
  if (p.health.status === 'failed') return <span title={title}><Badge tone="red">{t('providers.registry.health.failed')}</Badge></span>
  if (p.live && !p.live.configured && p.enabled) return <Badge tone="amber">{t('providers.registry.health.notConfigured')}</Badge>
  return <Badge>{t('providers.registry.health.untested')}</Badge>
}

export function KeysList({ provider: p }: { provider: RegistryProviderView }) {
  const t = useTranslations('controller.console')
  if (!p.secrets.length) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {p.secrets.map(s => (
        <li key={`${s.field}:${s.env}`} className="inline-flex items-center gap-1">
          {s.set === true ? (
            <Check aria-hidden className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
          ) : s.set === false ? (
            <CircleAlert aria-hidden className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          ) : (
            <CircleHelp aria-hidden className="h-3.5 w-3.5 text-foreground-muted" />
          )}
          <code dir="ltr" className="font-mono">{s.env}</code>
          <span className="text-foreground-muted">
            {s.set === true ? t('providers.registry.keySet') : s.set === false ? t('providers.registry.keyMissing') : t('providers.registry.keyUnknown')}
          </span>
        </li>
      ))}
    </ul>
  )
}
