import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { importStatement, MAX_STATEMENT_BYTES, previewStatement } from '@/lib/finance/bank-reconciliation/imports'
import { fail, isUuid, rupeesToPaise, text } from '@/lib/finance/bank-reconciliation/http'

export const dynamic = 'force-dynamic'

// POST multipart: file, mode (preview | import), password (protected PDFs), bankHint, accountId, and for a new
// account nickname / openingBalance. The file is parsed in memory and never stored; the password only reaches
// the parser and is never logged. Preview saves nothing; import saves the new lines and matches them.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'financial:write')
  if (admin instanceof NextResponse) return admin
  if (Number(request.headers.get('content-length') || 0) > MAX_STATEMENT_BYTES + 64 * 1024) return fail('too_large')
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!form || !file || typeof file === 'string') return fail('file_required')
  if (file.size > MAX_STATEMENT_BYTES) return fail('too_large')
  const field = (k: string, max = 200) => text(form.get(k), max)

  const accountId = field('accountId', 40)
  if (accountId && !isUuid(accountId)) return fail('account_not_found')
  const upload = {
    fileName: (file.name || 'statement').slice(0, 255),
    bytes: new Uint8Array(await file.arrayBuffer()),
    password: typeof form.get('password') === 'string' ? (form.get('password') as string).slice(0, 128) || null : null,
    bankHint: field('bankHint', 32),
    accountId,
  }

  if (field('mode', 10) !== 'import') {
    const preview = await previewStatement(upload)
    return preview.ok ? NextResponse.json(preview) : NextResponse.json(preview, { status: preview.error === 'too_large' ? 413 : preview.error === 'account_not_found' ? 404 : 422 })
  }
  const opening = rupeesToPaise(field('openingBalance', 20))
  if (Number.isNaN(opening)) return fail('amount_invalid')
  const result = await importStatement(
    { ...upload, newAccount: { nickname: field('nickname', 60), ...(opening !== undefined ? { openingBalancePaise: opening } : {}) } },
    admin.adminId
  )
  if (result.ok) return NextResponse.json(result, { status: 201 })
  const status = result.error === 'already_imported' ? 409 : result.error === 'account_not_found' ? 404 : result.error === 'too_large' ? 413 : 422
  return NextResponse.json(result, { status })
}
