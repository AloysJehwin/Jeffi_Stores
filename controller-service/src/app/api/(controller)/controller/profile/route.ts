import type { NextRequest } from 'next/server'
import { profileOverview, renameSelf, setGithubLoginSelf } from '@controller/lib/team-access/profile'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

// My profile: any active member, about themselves only.
export async function GET(req: NextRequest) {
  return controllerRoute(req, null, s => profileOverview(req, s))
}

export async function PATCH(req: NextRequest) {
  return controllerRoute(req, null, async s => {
    const b = await body(req)
    const out: Record<string, unknown> = {}
    if (b.name !== undefined || b.githubLogin === undefined) Object.assign(out, await renameSelf(req, s, b.name))
    if (b.githubLogin !== undefined) Object.assign(out, await setGithubLoginSelf(req, s, b.githubLogin))
    return out
  })
}
