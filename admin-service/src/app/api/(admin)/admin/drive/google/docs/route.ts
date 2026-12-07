import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor } from '@/lib/drive/http'
import { docLink, editInDocs, readDoc } from '@/lib/google-workspace/docs'
import { docKeyFor, isDocKey, MAX_DOC_CHARS } from '@/lib/google-workspace/doc-types'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Long text <-> Google Docs. GET ?key= the linked doc; POST edit (open or create), pull, or import a
// pasted doc. The text goes back to the form; saving the record stays with the form.
export async function GET(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const key = request.nextUrl.searchParams.get('key')
  if (!isDocKey(key)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    return NextResponse.json({ doc: await docLink(docKeyFor(key, actor.review)) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return workspaceFailure(err, 'Google Docs')
  }
}

interface Body {
  action?: unknown
  key?: unknown
  title?: unknown
  text?: unknown
  fresh?: unknown
  docId?: unknown
  link?: unknown
}

export async function POST(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as Body | null
  const bad = async () => {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  if (!body || (body.key != null && !isDocKey(body.key))) return bad()
  const raw = (body.key as string | null | undefined) ?? null
  const key = raw && docKeyFor(raw, actor.review)
  try {
    if (body.action === 'edit') {
      if (typeof body.title !== 'string' || typeof body.text !== 'string' || body.text.length > MAX_DOC_CHARS) return bad()
      const doc = await editInDocs({ key, title: body.title, text: body.text, fresh: body.fresh === true, adminId: actor.adminId, review: actor.review })
      if (!doc.existed) await auditWorkspace(request, actor.adminId, 'export', 'Created a Google Doc', { key })
      return NextResponse.json(doc)
    }
    if (body.action === 'pull' || body.action === 'import') {
      const link = body.action === 'import' ? String(body.link ?? '') : null
      const out = await readDoc({ key, docId: typeof body.docId === 'string' ? body.docId : null, link, adminId: actor.adminId, review: actor.review })
      await auditWorkspace(request, actor.adminId, 'import', 'Read text from a Google Doc', { key })
      return NextResponse.json(out)
    }
    return bad()
  } catch (err) {
    return workspaceFailure(err, 'Google Docs')
  }
}
