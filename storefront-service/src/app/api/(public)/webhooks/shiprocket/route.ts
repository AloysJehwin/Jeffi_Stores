import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { handleShiprocketWebhook } from '@/lib/shipping/providers/shiprocket-webhook'

export const dynamic = 'force-dynamic'

/** Shiprocket status pushes; the store is the Host. See lib/shipping/providers/shiprocket-webhook. */
export const POST = (request: NextRequest) => runWithAuditActor('shiprocket', () => handleShiprocketWebhook(request))
