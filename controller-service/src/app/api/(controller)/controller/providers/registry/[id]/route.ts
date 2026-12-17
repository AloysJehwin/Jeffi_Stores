import type { NextRequest } from 'next/server'
import { body, controllerRoute } from '@controller/lib/team-access/http'
import { deleteProvider, getProvider, updateProvider } from '@controller/lib/provider-registry/repo'
import { parsePatch } from '@controller/lib/provider-registry/service'
import { afterWrite } from '@controller/lib/provider-registry/audit'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return controllerRoute(req, 'providers:write', async s => {
    const current = await getProvider((await params).id)
    const patch = parsePatch(current, await body(req))
    await updateProvider(current, patch, s.email)
    const fields = Object.keys(patch)
    const what = patch.enabled !== undefined && fields.length === 1 ? (patch.enabled ? 'Switched on' : 'Switched off') : 'Updated'
    await afterWrite(s, req, { action: 'update', kind: current.kind, id: current.id, slug: current.slug, summary: `${what} ${current.kind} provider ${current.label}`, metadata: { fields } })
    return { provider: await getProvider(current.id) }
  })
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return controllerRoute(req, 'providers:write', async s => {
    const current = await getProvider((await params).id)
    await deleteProvider(current)
    await afterWrite(s, req, { action: 'delete', kind: current.kind, id: current.id, slug: current.slug, summary: `Removed ${current.kind} provider ${current.label}` })
    return { ok: true }
  })
}
