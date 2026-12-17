import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { handleCourierWebhook } from '@/lib/shipping/providers/generic/webhook'

export const dynamic = 'force-dynamic'

/** Status pushes from couriers added in the controller's provider registry; the store is the Host. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return runWithAuditActor(`courier:${slug}`, () => handleCourierWebhook(request, slug))
}
