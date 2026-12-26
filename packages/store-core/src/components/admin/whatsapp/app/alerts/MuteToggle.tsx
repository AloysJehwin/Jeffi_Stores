'use client'

import { Volume2, VolumeX } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { setMuted, useAlertsMuted } from './sound'

export default function MuteToggle() {
  const muted = useAlertsMuted()
  const t = useTranslations('admin.customers')
  const label = muted ? t('waApp.alerts.unmute') : t('waApp.alerts.mute')
  return (
    <button
      type="button"
      onClick={() => setMuted(!muted)}
      aria-pressed={muted}
      aria-label={label}
      title={label}
      className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary"
    >
      {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
    </button>
  )
}
