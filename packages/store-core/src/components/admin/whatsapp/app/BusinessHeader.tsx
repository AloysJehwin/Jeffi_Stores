'use client'

import { Settings } from 'lucide-react'
import { useTranslations } from 'next-intl'
import WaAvatar from './avatar'
import { useWaApp } from './context'
import Ltr from '@/components/ui/Ltr'

export const qualityDot = (q: string | null | undefined) => (q === 'GREEN' ? 'bg-emerald-500' : q === 'YELLOW' ? 'bg-amber-500' : q === 'RED' ? 'bg-red-500' : 'bg-foreground-muted')

export type T = ReturnType<typeof useTranslations<'admin.customers'>>

// i18n-keys: admin.customers.waApp.quality.*
// i18n-keys: admin.customers.waApp.numberStatus.*
/** A Meta quality rating or number status in words; one we do not know shows as Meta sent it. */
export function metaWord(t: T, group: 'quality' | 'numberStatus', value: string | null | undefined): string {
  const raw = value ? value.toLowerCase() : 'unknown'
  const key = `waApp.${group}.${raw}`
  return t.has(key) ? t(key) : raw
}

/** Above the chat list: the store's WhatsApp identity (photo, verified name, number, quality) and the settings button. */
export default function BusinessHeader({ onOpenSettings, settingsOpen }: { onOpenSettings: () => void; settingsOpen: boolean }) {
  const { connection } = useWaApp()
  const t = useTranslations('admin.customers')
  const c = connection.connected
  if (!c) return null
  const name = c.verifiedName || c.number
  const quality = metaWord(t, 'quality', c.quality)
  return (
    <div data-tour="whatsapp.header" className="flex items-center gap-3 border-b border-border-default bg-surface-secondary px-3 py-2.5">
      <WaAvatar name={name} colorKey={c.number} src={c.profilePictureUrl} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{name}</p>
        <p className="flex items-center gap-1.5 truncate text-xs text-foreground-muted">
          <span title={c.status ? t('waApp.header.qualityStatus', { quality, status: metaWord(t, 'numberStatus', c.status) }) : t('waApp.header.quality', { quality })} className={`h-2 w-2 shrink-0 rounded-full ${qualityDot(c.quality)}`} aria-label={t('waApp.header.numberQuality', { quality })} />
          <span className="truncate"><Ltr>{c.number}</Ltr></span>
        </p>
      </div>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t('waApp.header.settings')}
        aria-expanded={settingsOpen}
        title={t('waApp.header.settings')}
        className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated"
      >
        <Settings className="h-5 w-5" />
      </button>
    </div>
  )
}
