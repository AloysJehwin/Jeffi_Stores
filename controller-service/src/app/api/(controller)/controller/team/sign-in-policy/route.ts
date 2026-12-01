import type { NextRequest } from 'next/server'
import { readSignInPolicy, writeSignInPolicy } from '@controller/lib/team-access/sign-in-policy'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// The admin sign-in policy for every store: allowed methods, passkey-required roles, minimum methods and step-ups.
// GET = the policy in force; PUT = save it (Team & access write, behind a fresh step-up). Answers with the saved copy.
export async function GET(req: NextRequest) {
  return controllerRoute(req, 'team:read', () => readSignInPolicy())
}

export async function PUT(req: NextRequest) {
  return controllerRoute(req, 'team:write', async s => writeSignInPolicy(s, await body(req), req))
}
