'use client'

import { Volume2, VolumeX } from 'lucide-react'
import { setMuted, useAlertsMuted } from './sound'

export default function MuteToggle() {
  const muted = useAlertsMuted()
  const label = muted ? 'Unmute alerts' : 'Mute alerts'
  return (
    <button
      type="button"
      onClick={() => setMuted(!muted)}
      aria-pressed={muted}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary"
    >
      {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
    </button>
  )
}
