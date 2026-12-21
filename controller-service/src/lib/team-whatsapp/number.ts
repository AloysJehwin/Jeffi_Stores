import 'server-only'
import { listTenantSenders, PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import type { TeamWaNumberStatus } from './types'

// Whether the platform has a Team WhatsApp number (tenant_messaging_senders, audience 'team'), masked.

export const maskNumber = (n: string | null | undefined): string | null => {
  const d = (n ?? '').replace(/\D/g, '')
  return d.length >= 4 ? `••••${d.slice(-4)}` : null
}

export async function teamNumberStatus(): Promise<TeamWaNumberStatus> {
  const row = (await listTenantSenders(PLATFORM_TENANT_ID)).find(s => s.channel === 'whatsapp' && s.audience === 'team' && s.status !== 'disabled')
  return {
    bound: row?.status === 'active',
    number: maskNumber(row?.sender),
    provider: row?.provider ?? null,
    pending: row?.status === 'pending',
    bindHref: '/providers/numbers#team',
  }
}
