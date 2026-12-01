'use client'

import { Settings } from 'lucide-react'
import WaAvatar from './avatar'
import { useWaApp } from './context'

export const qualityDot = (q: string | null | undefined) => (q === 'GREEN' ? 'bg-emerald-500' : q === 'YELLOW' ? 'bg-amber-500' : q === 'RED' ? 'bg-red-500' : 'bg-foreground-muted')

/** Above the chat list: the store's WhatsApp identity (photo, verified name, number, quality) and the settings button. */
export default function BusinessHeader({ onOpenSettings, settingsOpen }: { onOpenSettings: () => void; settingsOpen: boolean }) {
  const { connection } = useWaApp()
  const c = connection.connected
  if (!c) return null
  const name = c.verifiedName || c.number
  return (
    <div className="flex items-center gap-3 border-b border-border-default bg-surface-secondary px-3 py-2.5">
      <WaAvatar name={name} colorKey={c.number} src={c.profilePictureUrl} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{name}</p>
        <p className="flex items-center gap-1.5 truncate text-xs text-foreground-muted">
          <span title={`Quality: ${c.quality ? c.quality.toLowerCase() : 'unknown'}${c.status ? ` · ${c.status.toLowerCase()}` : ''}`} className={`h-2 w-2 shrink-0 rounded-full ${qualityDot(c.quality)}`} aria-label={`Number quality ${c.quality ? c.quality.toLowerCase() : 'unknown'}`} />
          <span className="truncate">{c.number}</span>
        </p>
      </div>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="WhatsApp settings"
        aria-expanded={settingsOpen}
        title="WhatsApp settings"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated"
      >
        <Settings className="h-5 w-5" />
      </button>
    </div>
  )
}
