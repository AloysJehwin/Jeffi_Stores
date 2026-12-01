import { NextRequest } from 'next/server'
import { proxyAdminMessaging } from '@/lib/messaging/proxy'

type Ctx = { params: Promise<{ path: string[] }> }

// proxyAdminMessaging checks the scope before forwarding.
async function handle(req: NextRequest, ctx: Ctx, scope: string) {
  const { path } = await ctx.params
  return proxyAdminMessaging(req, `/v2/templates/${path.map(encodeURIComponent).join('/')}`, scope)
}

export const GET = (req: NextRequest, ctx: Ctx) => handle(req, ctx, 'templates:read')
export const POST = (req: NextRequest, ctx: Ctx) => handle(req, ctx, 'templates:write')
export const PUT = (req: NextRequest, ctx: Ctx) => handle(req, ctx, 'templates:write')
export const DELETE = (req: NextRequest, ctx: Ctx) => handle(req, ctx, 'templates:write')
