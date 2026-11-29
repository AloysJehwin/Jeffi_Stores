import type { NextRequest } from 'next/server'
import { removeTotp, setUpTotp } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// {} → a new secret and QR (kept server-side for 10 minutes); { code } → the authenticator app is set up or replaced.
export async function POST(req: NextRequest) {
  return controllerRoute(req, null, async s => setUpTotp(req, s, (await body(req)).code))
}

export async function DELETE(req: NextRequest) {
  return controllerRoute(req, null, s => removeTotp(req, s))
}
