import type { NextRequest } from 'next/server'
import { reissueCertificate, revokeCertificate } from '@controller/lib/team-access/members'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// Re-issue a member's certificate (the old one is revoked first); they download the new one once from the certificate portal.
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => reissueCertificate(s, id, req))
}

// Revoke it now: it stops working at sign-in and the member's sessions end.
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, 'team:write', async s => revokeCertificate(s, id, req))
}
