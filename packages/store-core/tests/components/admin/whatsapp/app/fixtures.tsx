import type { ReactNode } from 'react'
import { WaAppProvider, type WaAppValue } from '@/components/admin/whatsapp/app/context'
import { DEFAULT_INBOX_SETTINGS, type WhatsAppConnection } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'

export const BASE_CONNECTION: WhatsAppConnection = { configured: true, missing: [], appId: 'app', configId: 'cfg', graphVersion: 'v21.0', connected: null, otherProvider: null, canManage: true }
export const CONNECTED: WhatsAppConnection = {
  ...BASE_CONNECTION,
  connected: {
    number: '+919876543210',
    verifiedName: 'Jeffi Shop',
    phoneNumberId: 'pn',
    wabaId: 'wa',
    mode: 'cloud',
    quality: 'GREEN',
    status: 'CONNECTED',
    connectedAt: '2026-01-01T00:00:00Z',
    templates: { approved: 5, pending: 1, rejected: 0 },
    sync: { contacts: null, history: null },
    profilePictureUrl: null,
    about: null,
    token: { expiresAt: null, needsReconnect: false, expiringSoon: false, reason: null },
  },
}

export const chat = (over: Partial<SupportSession> & { id: string }): SupportSession =>
  ({
    ticket: null,
    status: 'open',
    channel: 'whatsapp',
    handler: 'human',
    createdAt: '2026-01-01T00:00:00Z',
    closedAt: null,
    lastMessageAt: '2026-01-02T10:00:00Z',
    customer: { id: null, name: 'Asha Verma', email: null, phone: '+919800000001' },
    adminName: null,
    assignedAdminId: null,
    unread: 0,
    waProvider: 'meta',
    labels: [],
    ...over,
  }) as unknown as SupportSession

export const waValue = (over: Partial<WaAppValue> = {}): WaAppValue => ({
  connection: CONNECTED,
  settings: DEFAULT_INBOX_SETTINGS,
  me: { adminId: 'a-1', canWrite: true, isOwner: true },
  refresh: async () => {},
  ...over,
})

export const Wa = ({ children, value }: { children: ReactNode; value?: Partial<WaAppValue> }) => <WaAppProvider value={waValue(value)}>{children}</WaAppProvider>

export const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
