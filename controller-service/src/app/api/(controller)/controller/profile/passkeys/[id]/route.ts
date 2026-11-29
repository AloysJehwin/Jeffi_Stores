import type { NextRequest } from 'next/server'
import { removePasskey, renamePasskey } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, null, async s => renamePasskey(req, s, id, (await body(req)).name))
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  return controllerRoute(req, null, s => removePasskey(req, s, id))
}
