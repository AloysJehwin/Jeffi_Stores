import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor, reqMeta } from '@/lib/drive/http'
import { importFromGoogle, isUuid, MAX_ITEMS } from '@/lib/google-workspace/transfer'
import { isGoogleId } from '@/lib/google-workspace/types'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Copy picked Google Drive files and folders into one of our folders (null: the admin's own).
export async function POST(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as { ids?: unknown; folderId?: unknown; format?: unknown } | null
  const ids = Array.isArray(body?.ids) ? body.ids.filter((v): v is string => isGoogleId(v) && v !== 'root') : []
  const folderId = body?.folderId ?? null
  if (!ids.length || ids.length > MAX_ITEMS || (folderId !== null && !isUuid(folderId))) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    const out = await importFromGoogle(actor, { ids, folderId, format: body?.format === 'pdf' ? 'pdf' : 'office' }, reqMeta(request))
    await auditWorkspace(request, actor.adminId, 'import', `Imported ${out.files} file(s) from Google Drive`, { files: out.files, folders: out.folders })
    return NextResponse.json(out)
  } catch (err) {
    return workspaceFailure(err, 'Import')
  }
}
