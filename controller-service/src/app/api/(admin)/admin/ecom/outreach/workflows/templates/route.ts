import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { createFromTemplate, libraryAgentSlugs, TemplateUnresolved } from '@controller/lib/outreach/workflows/template-setup'
import { listWorkflowTemplates } from '@controller/lib/outreach/workflows/templates'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

// GET → { templates: { key, name, description, audience, trigger, category, requirements }[], libraryAgents }; libraryAgents are the agent slugs that can be created from the library.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ templates: listWorkflowTemplates(), libraryAgents: libraryAgentSlugs() })
  } catch (e) {
    return failure(e)
  }
}

const Choice = z.object({ use: z.string().trim().max(120).optional(), create: z.boolean().optional(), leave: z.boolean().optional() })
const Setup = z.object({
  key: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(120).optional(),
  // Keyed `${kind}:${name}` as the template lists its requirements.
  choices: z.record(z.string().max(200), Choice).refine(v => Object.keys(v).length <= 50, 'Too many choices').optional(),
})

// POST { key, name?, choices? } → { workflow, validation, unconfigured } 201: the draft from a template once every requirement is matched, picked, created from the library or left. 422 { error, unresolved } while one is open; nothing is created then.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Setup.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(await createFromTemplate(parsed.data, admin), { status: 201 })
  } catch (e) {
    if (e instanceof TemplateUnresolved) return NextResponse.json({ error: e.message, unresolved: e.unresolved }, { status: 422 })
    return failure(e)
  }
}
