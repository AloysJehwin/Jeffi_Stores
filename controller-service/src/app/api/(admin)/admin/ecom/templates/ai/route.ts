export const maxDuration = 120

import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { resolveAiScope, aiDenial } from '@/lib/auth/ai-scope'
import { storeDescriptorForPrompt } from '@/lib/catalog/brand'
import { listTemplateVariables } from '@/lib/templates/variables'
import { enrichField, parseEnrichBody } from '@/lib/ai/enrich-field'
import { enrichmentStatus } from '@/lib/ai/enrichment-gate'
import { controllerApi } from '@/lib/i18n/api-text'

// The editor's per-field "enrich with AI" for standard templates: the store admin's /admin/ai-enrich-field, run as the
// platform (this host has no store, so it goes through the AI gateway on the platform's own account at no wallet charge).
// GET says whether the sparkles show (AIEnrichButton asks first).
export async function GET(req: NextRequest) {
  const admin = await requireAdminScope(req, 'templates:read')
  if (admin instanceof NextResponse) return admin
  return enrichmentStatus()
}

export async function POST(req: NextRequest) {
  const admin = await requireAdminScope(req, 'templates:write')
  if (admin instanceof NextResponse) return admin
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: await controllerApi('invalidJson') }, { status: 400 })
  const scope = resolveAiScope(body.scope)
  if (!scope) return NextResponse.json({ error: await controllerApi('invalidAiScope') }, { status: 400 })
  const denied = aiDenial(admin.role, admin.scopes, scope)
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })

  try {
    const [store, builtins] = await Promise.all([storeDescriptorForPrompt(), listTemplateVariables().catch(() => undefined)])
    const result = await enrichField({ store, builtins, ...parseEnrichBody(body) })
    return NextResponse.json({ result })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'AI service error' }, { status: err?.status ?? 503 })
  }
}
