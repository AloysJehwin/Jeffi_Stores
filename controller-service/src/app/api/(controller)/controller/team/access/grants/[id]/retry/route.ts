import type { NextRequest } from 'next/server'
import { controllerRoute } from '@controller/lib/team-access/http'
import { retryGrant } from '@controller/lib/team-access/provisioning/reconcile'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// A failed role grant: reset its retries and try it now.
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => ({ result: await retryGrant(s, id, req) }))
}
