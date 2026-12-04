import type { NextRequest } from 'next/server'
import { revokeDevice } from '@controller/lib/team-access/dev-credentials/devices'
import { controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// A team manager signing out anyone's terminal.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return controllerRoute(req, 'team:write', async (s) => revokeDevice(s, (await params).id, null, req))
}
