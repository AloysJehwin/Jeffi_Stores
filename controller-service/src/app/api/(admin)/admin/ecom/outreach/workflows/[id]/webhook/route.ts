import { NextRequest, NextResponse } from 'next/server'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { rotateWebhookToken } from '@controller/lib/outreach/workflows/store'
import { failure, UUID, type IdCtx } from '../../_shared'

export const dynamic = 'force-dynamic'

// The apex routes /api/webhooks/* to the controller (service-routing.ts PLATFORM_WEBHOOKS), like the Meta webhook.
const baseUrl = () => `https://${ROOT_DOMAIN}`

// POST → rotates the webhook secret and returns { token, url } once; only its hash is kept. Send it as x-workflow-token.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    const { token } = await rotateWebhookToken(id, admin)
    return NextResponse.json({ token, url: `${baseUrl()}/api/webhooks/outreach-workflows/${id}` })
  } catch (e) {
    return failure(e)
  }
}
