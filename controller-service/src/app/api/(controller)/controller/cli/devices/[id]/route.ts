import type { NextRequest } from 'next/server'
import { revokeDevice } from '@controller/lib/team-access/dev-credentials/devices'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return controllerRoute(req, null, async (s) => revokeDevice(s, (await params).id, s.userId, req))
}
