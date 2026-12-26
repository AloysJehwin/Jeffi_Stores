import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { handleShip24Webhook } from '@/lib/shipping/aggregators/ship24-webhook'

export const dynamic = 'force-dynamic'

/** Ship24's tracking updates for a store abroad on its own Ship24 account; the store is the URL slug. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  return runWithAuditActor('ship24', () => handleShip24Webhook(request, tenant))
}
