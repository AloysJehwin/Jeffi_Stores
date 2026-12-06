import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { parseBody } from '@/lib/shared/validate'
import { listCustomTemplateVariables, listTemplateVariables } from '@/lib/templates/variables'
import { CreateSchema } from './_lib/schema'

export const dynamic = 'force-dynamic'

// Every composer reads this, so any area that sends messages may list; edits are Site Controls (settings:write).
const READ_SCOPES = ['settings:read', 'templates:read', 'mailer:read', 'campaigns:read', 'customers:read', 'crm:read', 'orders:read', 'invoices:read', 'quotations:read', 'subscriptions:read', 'business_rfqs:read']

export async function GET(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!READ_SCOPES.some(s => hasScope(admin.role, admin.scopes, s))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const [variables, custom] = await Promise.all([
    listTemplateVariables(),
    listCustomTemplateVariables().catch(() => []),
  ])
  return NextResponse.json({ variables, custom })
}

export async function POST(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }

  const raw = await req.json().catch(() => null)
  if (!raw) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidJson') }, { status: 400 })
  }
  const parsed = parseBody(CreateSchema, raw)
  if (!parsed.ok) return parsed.response
  const { key, label, description, value, isEnabled } = parsed.data

  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO template_variables (key, label, description, value, is_enabled)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [key, label, description, value, isEnabled]
    )
    return NextResponse.json({ id: row?.id }, { status: 201 })
  } catch (e: any) {
    if (e?.code === '23505') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.templateVariables.duplicateKey') }, { status: 409 })
    }
    throw e
  }
}
