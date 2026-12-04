import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { handleMyntraCallback } from '@/lib/marketplace/myntra-callbacks'

export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ path?: string[] }> }

/** Myntra's order, packet and return calls; the store is the Host. See lib/marketplace/myntra-callbacks. */
const handle = (request: NextRequest, context: Context) =>
  runWithAuditActor('myntra', async () => handleMyntraCallback(request, (await context.params).path ?? []))

export const GET = handle
export const POST = handle
export const PUT = handle
