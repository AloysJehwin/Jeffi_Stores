import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { createWorkflow, listWorkflows } from '@controller/lib/outreach/workflows/store'
import { AudienceSchema, failure } from './_shared'

export const dynamic = 'force-dynamic'

// GET → { workflows } with per-status run counts.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ workflows: await listWorkflows() })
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
