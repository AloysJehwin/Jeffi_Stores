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
import { slotsOf, templateSlots } from '@controller/lib/outreach/workflows/template-slots'
import { waApprovals } from '@controller/lib/outreach/workflows/wa-approvals'
import { activeWhatsAppProvider, approvedOnProvider } from '@/lib/messaging/wa-provider'
import { getLibraryTemplate, messagingTenant, serviceToken } from '@/lib/messaging/library'
import { aiActiveProviders } from '@/lib/shared/ai-client'
import { outreachPool } from '@controller/lib/outreach/db'
import { listMembers } from '@controller/lib/team-whatsapp/store'
import { isControllerRole, ROLE_LABELS } from '@/lib/controller-auth/roles'
import { failure } from '../_shared'
import { resilientFetch } from '@jeffi/resilience'
import { NON_UTILITY_WA_SLUGS } from '@jeffi/api-contracts/src/wa-utility'
import { planSlots, withBrandToken, type WaBlocks } from '@jeffi/api-contracts/src/whatsapp-rules'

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

/** The library's templates for a channel, those kept from the stores too, from messaging-service, else the DB; neither answering gives an empty picker. */
async function libraryTemplates(channel: 'whatsapp' | 'sms'): Promise<Row[]> {
  try {
    const { tenantId, slug } = await messagingTenant()
    const r = await resilientFetch('messaging', `${MESSAGING_URL}/v2/templates?channel=${channel}&every=1`, { headers: { authorization: `Bearer ${serviceToken(tenantId, slug)}` }, cache: 'no-store' })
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

const TEMPLATE_SLUG = /^[a-z0-9][a-z0-9/_-]{0,79}$/

/** One template's text and blocks: messaging-service, else the shared DB (it is not run locally). */
async function templateSource(slug: string): Promise<{ body: string; blocks: WaBlocks | null } | null> {
  const t = await getLibraryTemplate('whatsapp', slug).catch(() => null)
  if (t) return { body: t.body, blocks: (t.blocks as WaBlocks | null) ?? null }
  const r = await outreachPool()
    .query(
      `SELECT ver.body, ver.blocks
         FROM template t JOIN template_family f ON f.id = t.family_id JOIN template_variant v ON v.id = t.current_variant_id JOIN template_version ver ON ver.id = v.current_version_id
        WHERE t.channel = 'whatsapp' AND f.tenant_id = $1 AND f.slug = $2 AND f.space = 'store' AND NOT f.flagship_only LIMIT 1`,
      [PLATFORM_TENANT, slug]
    )
    .catch(() => null)
  const row = r?.rows[0]
  return row ? { body: row.body ?? '', blocks: row.blocks ?? null } : null
}

/** An SMS template's {{names}}, one row each; the ones messaging-service fills are not asked for. */
async function smsTemplateParams(slug: string) {
  if (!TEMPLATE_SLUG.test(slug)) return { status: 400, body: { error: 'Pick a template' } }
  const t = await getLibraryTemplate('sms', slug).catch(() => null)
  const keys = t ? slotsOf('sms', t.body, null) : (await templateSlots())?.sms[slug]
  if (!keys) return { status: 404, body: { error: 'Template not found' } }
  return { status: 200, body: { params: keys.map(key => ({ key, kind: 'body', label: `{{${key}}}` })) } }
}

/**
 * The values a template takes, one row each, in the slot layout planSlots gives the send: the body's own {{1}}..{{k}} (keys are
 * the numbers the template stores), then the header media and the link button, whose variables are numbered after the body
 * (and after {{brand_name}}, which every send fills from the store's name and is not asked for).
 */
async function templateParams(slug: string) {
  if (!TEMPLATE_SLUG.test(slug)) return { status: 400, body: { error: 'Pick a template' } }
  if (NON_UTILITY_WA_SLUGS.includes(slug)) return { status: 200, body: { params: [], unavailable: 'Workflows send utility templates only' } }
  const src = await templateSource(slug)
  if (!src) return { status: 404, body: { error: 'Template not found' } }
  const plan = planSlots(src.body, src.blocks, src.blocks?.variables ?? {})
  const params: { key: string; kind: 'body' | 'header' | 'button'; label: string; example?: string; description?: string }[] = plan.bodySlots.map(n => ({ key: n, kind: 'body', label: `{{${n}}}`, ...(plan.samples[n] ? { example: plan.samples[n] } : {}) }))
  if (plan.media) params.push({ key: 'header', kind: 'header', label: 'Header media link', description: 'An https link to the image, video or document shown above the message.', ...(plan.samples[plan.media.to] ? { example: plan.samples[plan.media.to] } : {}) })
  const at = plan.links.findIndex(Boolean)
  if (at >= 0) {
    const link = plan.links[at]!
    const label = src.blocks?.buttons?.[at]?.label
    params.push({ key: 'button', kind: 'button', label: label ? `Link button: ${label}` : 'Link button', description: 'The page the button opens, as a full https address.', ...(plan.samples[link.to] ? { example: plan.samples[link.to] } : {}) })
  }
  return { status: 200, body: { params, preview: withBrandToken(src.body) } }
}

/** The AI gateway's active live models as `<provider>:<model>`, defaults first; none while the gateway does not answer. Outreach is the platform's own. */
async function liveModels(): Promise<{ value: string; label: string }[]> {
  const r = await aiActiveProviders('live', { cacheNamespace: 'platform' }).catch(() => null)
  const rows = (r?.capabilities?.live ?? []).flatMap(p => (p.models ?? []).map(m => ({ value: `${p.provider}:${m.id}`, label: `${p.label} · ${m.label}`, first: !!m.default })))
  return rows.sort((a, b) => Number(b.first) - Number(a.first)).map(({ value, label }) => ({ value, label }))
}

// GET → the pickers the editor needs: agents (with their slugs), other workflows, lists, approved WhatsApp templates (and where each
// is approved, for the send check), DLT SMS templates and usable tools.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    // ?load=<name>: one picker or one dependent field (a field's loadOptions), instead of the whole bundle.
    const load = req.nextUrl.searchParams.get('load')
    if (load === 'wa_templates') {
      const [rows, active] = await Promise.all([libraryTemplates('whatsapp'), activeWhatsAppProvider()])
      const picks = pickTemplates(rows.filter(utility), t => approvedOnProvider(t, active))
      return NextResponse.json({ options: picks.map(t => ({ value: t.slug, label: t.name, ...(t.approved ? {} : { description: 'Not approved yet' }) })) })
    }
    if (load === 'live_models') return NextResponse.json({ options: await liveModels() })
    // The hand-off's "Member": active controller members, of the chosen team when one is.
    if (load === 'team_members') {
      const role = req.nextUrl.searchParams.get('teamRole')
      const members = await listMembers(isControllerRole(role) ? role : null)
      return NextResponse.json({ options: members.map(m => ({ value: m.id, label: m.name, hint: ROLE_LABELS[m.role] })) })
    }
    if (load === 'wa_template_params' || load === 'sms_template_params') {
      const slug = String(req.nextUrl.searchParams.get('template') ?? '').trim()
      const r = await (load === 'sms_template_params' ? smsTemplateParams(slug) : templateParams(slug))
      return NextResponse.json(r.body, { status: r.status })
    }
    const provider = await activeWhatsAppProvider()
    const [skills, workflows, callable, leadLists, shopperLists, whatsapp, sms, connections, slots] = await Promise.all([
      listSkills({ tenantId: null }),
      listWorkflows(),
      callableInputsByWorkflow().catch(() => new Map()),
      listLists(SHOWCASE_PROGRAM),
      listLists(contactProgram('shopper')),
      libraryTemplates('whatsapp'),
      libraryTemplates('sms'),
      listConnections().catch(() => []),
      templateSlots(),
    ])
    // Every WhatsApp row, not only the utility ones: a send the picker hides can still sit in a saved graph.
    const approvals = await waApprovals(whatsapp)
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
      templateSlots: slots,
      waApprovals: approvals,
      whatsappProvider: provider,
      connections: connections.map(c => ({ id: c.id, name: c.name, kind: c.kind })),
      tools,
    })
  } catch (e) {
    return failure(e)
  }
}
