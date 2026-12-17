export const maxDuration = 120

import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { resolveAiScope, aiDenial } from '@/lib/auth/ai-scope'
import { storeDescriptorForPrompt } from '@/lib/catalog/brand'
import { listTemplateVariables } from '@/lib/templates/variables'
import { enrichField, parseEnrichBody } from '@/lib/ai/enrich-field'
import { enrichmentStatus, refuseWhenEnrichmentOff } from '@/lib/ai/enrichment-gate'
import { ECOM_SOCIAL_ABOUT } from '@/lib/social/ideas'

// GET: whether this store's "AI enrich" buttons show (AIEnrichButton).
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return enrichmentStatus()
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  if (!body) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidJson') }, { status: 400 })
  }
  const scope = resolveAiScope(body.scope)
  if (!scope) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.ai.invalidScope') }, { status: 400 })
  }
  const denied = aiDenial(admin.role, admin.scopes, scope)
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })
  const off = await refuseWhenEnrichmentOff()
  if (off) return off

  try {
    // A controller member writing ecom's social posts: ecom is the one posting, not the flagship store.
    const ecom = !!admin.controller && scope === 'social:write'
    const [store, builtins] = await Promise.all([ecom ? ECOM_SOCIAL_ABOUT : storeDescriptorForPrompt(), listTemplateVariables().catch(() => undefined)])
    const result = await enrichField({ store, builtins, ...parseEnrichBody(body) })
    return NextResponse.json({ result })
  } catch (err: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.aiServiceError') }, { status: err?.status ?? 503 })
  }
}
