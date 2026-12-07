export const maxDuration = 180
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { aiDenial } from '@/lib/auth/ai-scope'
import { TemplateScenarioRequest } from '@/lib/ai/template-scenario.schema'
import { fillFromScenario, rateLimit, TemplateScenarioError } from '@/lib/ai/template-scenario'
import { AiWalletError } from '@/lib/ai/billing'
import { AiMediaError } from '@/lib/ai/media'
import { controllerApi } from '@/lib/i18n/api-text'

// "Fill from scenario" for standard templates: the store admin's /admin/ai/template-scenario as the platform library
// (isPlatformLibrary forced true; no store on this host, so text and image calls are the platform's own, at no wallet charge).
// One call per 10s per (admin, scenario).
export async function POST(req: NextRequest) {
  const admin = await requireAdminScope(req, 'templates:write')
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const denied = aiDenial(admin.role, admin.scopes, 'templates:write')
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })

  const parsed = TemplateScenarioRequest.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid body' }, { status: 400 })
  const body = parsed.data

  if (!rateLimit(admin.adminId, body.scenarioText)) return NextResponse.json({ error: await controllerApi('pleaseWaitAFewSecondsBeforeRetrying') }, { status: 429 })

  try {
    return NextResponse.json(await fillFromScenario(body, null, true, admin.email ?? null))
  } catch (err) {
    if (err instanceof AiWalletError) return NextResponse.json({ error: err.message, balanceInr: err.balanceInr, neededInr: err.neededInr }, { status: err.status })
    if (err instanceof AiMediaError) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof TemplateScenarioError) return NextResponse.json({ error: err.message }, { status: err.status })
    return NextResponse.json({ error: err instanceof Error ? err.message : 'AI service error' }, { status: 502 })
  }
}
