import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { createWorkflow, listFacets, listWorkflows, setWorkflowMeta } from '@controller/lib/outreach/workflows/store'
import { AudienceSchema, failure, UUID } from './_shared'

export const dynamic = 'force-dynamic'

// GET ?tag=a&tag=b&folder=name (folder= with no value: none)&q=text&archived=1 → { workflows, facets: { tags, folders } } with per-status run counts; facets are the tags and folders in use in the same (archived or live) view.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const sp = req.nextUrl.searchParams
  const archived = sp.get('archived') === '1'
  try {
    const [workflows, facets] = await Promise.all([
      listWorkflows({ archived, tags: sp.getAll('tag'), q: sp.get('q') ?? undefined, ...(sp.has('folder') ? { folder: sp.get('folder') ?? '' } : {}) }),
      listFacets({ archived }),
    ])
    return NextResponse.json({ workflows, facets })
  } catch (e) {
    return failure(e)
  }
}

const Organise = z
  .object({ id: z.string().regex(UUID, 'Invalid workflow id'), tags: z.array(z.string().max(60)).max(40).optional(), folder: z.string().max(120).nullable().optional() })
  .refine(v => v.tags !== undefined || v.folder !== undefined, 'Nothing to update')

// PATCH { id, tags?, folder? } → { workflow }: the list's labels, cleaned and capped (20 tags of 32 characters, a 60-character folder; folder null or '' clears it). Not a draft write.
export async function PATCH(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Organise.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { id, ...patch } = parsed.data
  try {
    return NextResponse.json({ workflow: await setWorkflowMeta(id, patch, admin) })
  } catch (e) {
    return failure(e)
  }
}

const Create = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  audience: AudienceSchema.optional(),
  templateKey: z.string().trim().min(1).max(64).optional(),
})

// POST { name, description?, audience?, templateKey? } → { workflow }
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Create.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ workflow: await createWorkflow(parsed.data, admin) }, { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
