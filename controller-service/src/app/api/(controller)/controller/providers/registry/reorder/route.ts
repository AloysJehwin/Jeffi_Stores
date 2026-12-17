import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { TeamError } from '@controller/lib/team-access/errors'
import { reorder } from '@controller/lib/provider-registry/repo'
import { kindOf } from '@controller/lib/provider-registry/validate'
import { afterWrite } from '@controller/lib/provider-registry/audit'

export const dynamic = 'force-dynamic'

// Set a kind's priorities from an ordered list of ids (first is tried first).
export async function POST(req: NextRequest) {
  return controllerRoute(req, 'providers:write', async s => {
    const b = await body(req)
    const kind = kindOf(b.kind)
    const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)) : []
    if (!ids.length || ids.length !== (b.ids as unknown[]).length || new Set(ids).size !== ids.length) throw new TeamError(400, 'ids must be a list of provider ids')
    await reorder(kind, ids, s.email)
    await afterWrite(s, req, { action: 'reorder', kind, summary: `Reordered ${kind} providers`, metadata: { ids } })
    return { ok: true }
  })
}
