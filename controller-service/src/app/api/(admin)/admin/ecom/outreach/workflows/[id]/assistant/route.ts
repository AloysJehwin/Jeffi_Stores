import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { contactProgram, SHOWCASE_PROGRAM } from '@controller/lib/outreach/agent/jobs'
import { listSkills } from '@controller/lib/outreach/agent/skill/store'
import { TOOL_MANIFEST } from '@controller/lib/outreach/agent/tool-manifest'
import { listLists } from '@controller/lib/outreach/lists'
import { outreachPool } from '@controller/lib/outreach/db'
import { WORKFLOW_TOOL_EXCLUDE } from '@controller/lib/outreach/workflows/node-manifest'
import { proposeEdit, recentStepErrors, type AssistantOptions } from '@controller/lib/outreach/workflows/assistant'
import { getWorkflow, listWorkflows } from '@controller/lib/outreach/workflows/store'
import { failure, GraphSchema, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'
import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'

export const dynamic = 'force-dynamic'

const Body = z.object({
  request: z.string().trim().min(1).max(2000),
  graph: GraphSchema,
  selectedNodeId: z.string().max(64).nullish(),
  history: z.array(z.object({ request: z.string().max(2000), summary: z.string().max(2000) })).max(6).optional(),
  includeErrors: z.boolean().optional(),
})

const PLATFORM_TENANT = '00000000-0000-0000-0000-000000000000'

async function templateNames(channel: 'whatsapp' | 'sms') {
  const r = await outreachPool().query(
    `SELECT f.slug, f.name FROM template t JOIN template_family f ON f.id = t.family_id
      WHERE t.channel = $1 AND f.tenant_id = $2 AND f.space = 'store' AND NOT f.flagship_only AND t.status <> 'archived'`,
    [channel, PLATFORM_TENANT]
  )
  // The assistant is not offered what a workflow may not send.
  const rows = r.rows.filter((x: { slug: string }) => channel !== 'whatsapp' || !NON_UTILITY_WA_SLUGS.includes(x.slug))
  return rows.map((x: { slug: string; name: string | null }) => ({ slug: x.slug, name: x.name || x.slug }))
}

async function loadOptions(workflowId: string): Promise<AssistantOptions> {
  const [skills, workflows, leadLists, shopperLists, whatsappTemplates, smsTemplates] = await Promise.all([
    listSkills({ tenantId: null }),
    listWorkflows(),
    listLists(SHOWCASE_PROGRAM),
    listLists(contactProgram('shopper')),
    templateNames('whatsapp').catch(() => []),
    templateNames('sms').catch(() => []),
  ])
  const exclude = new Set(WORKFLOW_TOOL_EXCLUDE)
  return {
    agents: skills.filter(s => !s.archived_at).map(s => ({ id: s.id, slug: s.slug, title: s.title })),
    workflows: workflows.filter(w => w.id !== workflowId).map(w => ({ id: w.id, name: w.name })),
    lists: [...leadLists, ...shopperLists].map(l => ({ id: l.id, name: l.name })),
    whatsappTemplates,
    smsTemplates,
    tools: Object.entries(TOOL_MANIFEST)
      .filter(([name, t]) => !exclude.has(name) && !(t.channels.length === 1 && t.channels[0] === 'voice'))
      .map(([name]) => ({ name })),
  }
}

// POST { request, graph, selectedNodeId?, history?, includeErrors? } → { proposal }. Spends AI credits; saves nothing: the editor applies the graph and saves it as a draft.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    if (!(await getWorkflow(id))) return NextResponse.json({ error: await controllerApi('workflowNotFound') }, { status: 404 })
    const b = parsed.data
    const [options, recentErrors] = await Promise.all([loadOptions(id), b.includeErrors ? recentStepErrors(id).catch(() => []) : Promise.resolve(undefined)])
    const proposal = await proposeEdit({ graph: b.graph as never, request: b.request, selectedNodeId: b.selectedNodeId ?? null, history: b.history, options, recentErrors })
    return NextResponse.json({ proposal })
  } catch (e) {
    return failure(e)
  }
}
