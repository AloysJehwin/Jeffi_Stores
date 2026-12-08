import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { contactProgram, SHOWCASE_PROGRAM } from '@controller/lib/outreach/agent/jobs'
import { listSkills } from '@controller/lib/outreach/agent/skill/store'
import { TOOL_MANIFEST } from '@controller/lib/outreach/agent/tool-manifest'
import { listLists } from '@controller/lib/outreach/lists'
import { WORKFLOW_TOOL_EXCLUDE } from '@controller/lib/outreach/workflows/node-manifest'
import { callableInputsByWorkflow } from '@controller/lib/outreach/workflows/nodes/callable'
import { listConnections } from '@controller/lib/outreach/workflows/connections'
import { listWorkflows } from '@controller/lib/outreach/workflows/store'
import { activeWhatsAppProvider, approvedOnProvider } from '@/lib/messaging/wa-provider'
import { messagingTenant, serviceToken } from '@/lib/messaging/library'
import { outreachPool } from '@controller/lib/outreach/db'
import { failure } from '../_shared'
import { resilientFetch } from '@jeffi/resilience'
import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'

export const dynamic = 'force-dynamic'

const MESSAGING_URL = (process.env.MESSAGING_URL || 'http://localhost:3101').replace(/\/$/, '')

interface Pick {
  slug: string
  name: string
  /** WhatsApp: approved on the provider that sends. */
  approved?: boolean
}

type Row = Record<string, any>
const PLATFORM_TENANT = '00000000-0000-0000-0000-000000000000'

/** messaging-service unreachable (it is not run locally): the platform's standard templates straight from the shared DB. */
async function dbTemplates(channel: 'whatsapp' | 'sms'): Promise<Row[]> {
  const r = await outreachPool().query(
    `SELECT f.slug, f.name, f.category, t.status, v.provider_ref, v.approval_status, v.aws_ref, v.aws_approval_status, v.meta_category
       FROM template t JOIN template_family f ON f.id = t.family_id LEFT JOIN template_variant v ON v.id = t.current_variant_id
      WHERE t.channel = $1 AND f.tenant_id = $2 AND f.space = 'store' AND NOT f.flagship_only`,
    [channel, PLATFORM_TENANT]
  )
  return r.rows
}

/** The library's templates for a channel, from messaging-service, else the DB; neither answering gives an empty picker. */
async function libraryTemplates(channel: 'whatsapp' | 'sms'): Promise<Row[]> {
  try {
    const { tenantId, slug } = await messagingTenant()
    const r = await resilientFetch('messaging', `${MESSAGING_URL}/v2/templates?channel=${channel}`, { headers: { authorization: `Bearer ${serviceToken(tenantId, slug)}` }, cache: 'no-store' })
    if (r.ok) return (await r.json()).items ?? []
  } catch {
    // falls through to the DB
  }
  return dbTemplates(channel).catch(() => [])
}

/** Workflows send Meta utility templates only, so the WhatsApp picker lists no others. */
const utility = (t: Row): boolean =>
  !NON_UTILITY_WA_SLUGS.includes(t.slug) &&
  (t.meta_category ? String(t.meta_category).toUpperCase() === 'UTILITY' : t.category !== 'marketing' && t.category !== 'otp')

/** Every live template, approved ones first: an unapproved one is still listed (hinted) so a draft can name it before Meta signs off. */
function pickTemplates(rows: Row[], approved: (t: Row) => boolean): Pick[] {
  return rows
    .filter(t => t.status !== 'archived')
    .map(t => ({ slug: t.slug, name: t.name || t.slug, approved: approved(t) }))
    .sort((a, b) => Number(b.approved) - Number(a.approved) || a.name.localeCompare(b.name))
}

// GET → the pickers the editor needs: agents (with their slugs), other workflows, lists, approved WhatsApp templates, DLT SMS templates and usable tools.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    const provider = await activeWhatsAppProvider()
    const [skills, workflows, callable, leadLists, shopperLists, whatsapp, sms, connections] = await Promise.all([
      listSkills({ tenantId: null }),
      listWorkflows(),
      callableInputsByWorkflow().catch(() => new Map()),
      listLists(SHOWCASE_PROGRAM),
      listLists(contactProgram('shopper')),
      libraryTemplates('whatsapp'),
      libraryTemplates('sms'),
      listConnections().catch(() => []),
    ])
    const exclude = new Set(WORKFLOW_TOOL_EXCLUDE)
    const tools = Object.entries(TOOL_MANIFEST)
      .filter(([name, t]) => !exclude.has(name) && !(t.channels.length === 1 && t.channels[0] === 'voice'))
      .map(([name, t]) => ({ name, effect: t.effect, group: t.group }))
    return NextResponse.json({
      agents: skills.filter(s => !s.archived_at).map(s => ({ id: s.id, slug: s.slug, title: s.title, description: s.description, status: s.status, audience: s.audience })),
      workflows: workflows.map(w => ({ id: w.id, name: w.name, status: w.status, published: w.published, ...(callable.has(w.id) ? { inputs: callable.get(w.id) } : {}) })),
      lists: [...leadLists, ...shopperLists].map(l => ({ id: l.id, name: l.name, program: l.program })),
      whatsappTemplates: pickTemplates(whatsapp.filter(utility), t => approvedOnProvider(t, provider)),
      smsTemplates: pickTemplates(sms, () => true).map(({ slug, name }) => ({ slug, name })),
      whatsappProvider: provider,
      connections: connections.map(c => ({ id: c.id, name: c.name, kind: c.kind })),
      tools,
    })
  } catch (e) {
    return failure(e)
  }
}
