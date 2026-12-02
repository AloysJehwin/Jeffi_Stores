import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAgent } from '@controller/lib/outreach/agent/skill/store'
import { coerceInputs } from '@controller/lib/outreach/agent/skill/inputs'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { normalizePhone } from '@controller/lib/outreach/phone'
import { getProgramState, ProgramStateError } from '@controller/lib/outreach/program-state'
import { InvalidTransitionError } from '@controller/lib/outreach/state'
import { LANGUAGES } from '@controller/lib/outreach/types'
import { startTestCall, TestCallError } from '@controller/lib/outreach/worker'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The fields a list row gives a lead, all required, plus the agent (default: the program's) and its own inputs.
const Body = z.object({
  phone: z.string().trim().min(1).max(20),
  language: z.enum(LANGUAGES),
  program: z.string().trim().min(1).max(64).default('showcase-offer'),
  businessName: z.string().trim().min(1).max(120),
  source: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(120),
  ownerName: z.string().trim().min(1).max(120),
  skillId: z.string().uuid().optional(),
  inputs: z.record(z.string(), z.unknown()).default({}),
})

// POST { phone, language, businessName, source, category, city, ownerName, skillId?, inputs? } → { callId }: a real call
// to one of the program's test numbers (platform admin only), built like a list row and run by the chosen agent.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const phone = normalizePhone(parsed.data.phone)
  if (!phone) return NextResponse.json({ error: 'Not a valid Indian mobile number' }, { status: 400 })
  try {
    const skillId = parsed.data.skillId ?? (await getProgramState(parsed.data.program)).default_skill_id ?? null
    let inputs: Record<string, unknown> = {}
    if (skillId) {
      const agent = await getAgent(skillId)
      if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
      if (agent.archived) return NextResponse.json({ error: 'This agent is archived' }, { status: 400 })
      const spec = agent.resolved.skill.meta.inputs ?? {}
      // the lead fields fill the role inputs; whatever else the agent declares as required must come in `inputs`
      const byRole = (role: string) => Object.entries(spec).find(([, s]) => s.role === role)?.[0]
      const raw: Record<string, unknown> = { ...parsed.data.inputs }
      const set = (role: string, v: unknown) => {
        const k = byRole(role)
        if (k) raw[k] = v
      }
      set('contact', phone)
      set('name', parsed.data.ownerName)
      set('language', parsed.data.language)
      const out = coerceInputs(spec, raw)
      if (out.errors.length) return NextResponse.json({ error: out.errors[0], errors: out.errors }, { status: 400 })
      inputs = out.inputs
    }
    const { callId } = await startTestCall({ ...parsed.data, phone, skillId, inputs }, admin.label)
    return NextResponse.json({ callId })
  } catch (e) {
    if (e instanceof TestCallError) return NextResponse.json({ error: e.message, ...(e.callId ? { callId: e.callId } : {}) }, { status: e.status })
    if (e instanceof ProgramStateError) return NextResponse.json({ error: e.message }, { status: 400 })
    if (e instanceof InvalidTransitionError) return NextResponse.json({ error: e.message }, { status: 409 })
    return serverError(e)
  }
}
