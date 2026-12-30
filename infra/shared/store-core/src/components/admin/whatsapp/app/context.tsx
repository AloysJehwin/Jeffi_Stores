'use client'

import { createContext, useContext } from 'react'
import type { InboxSettings, WhatsAppConnection } from '@/lib/support/inbox-types'

export interface WaMe {
  adminId: string
  canWrite: boolean
  isOwner: boolean
}

export interface WaAppValue {
  connection: WhatsAppConnection
  settings: InboxSettings
  me: WaMe
  /** Re-reads GET /api/admin/whatsapp (after the connection or the settings changed). */
  refresh: () => Promise<void>
}

const Ctx = createContext<WaAppValue | null>(null)
export const WaAppProvider = Ctx.Provider

export function useWaApp(): WaAppValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWaApp must be used inside <WaAppProvider>')
  return v
}
