import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor, reqMeta } from '@/lib/drive/http'
import { saveToGoogle, MAX_ITEMS } from '@/lib/google-workspace/transfer'
import { isGoogleId } from '@/lib/google-workspace/types'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_ITEMS + 1) : [])

// Copy our files and folders into a chosen Google Drive folder.
export async function POST(request: NextRequest) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as { fileIds?: unknown; folderIds?: unknown; googleFolderId?: unknown } | null
  const fileIds = strings(body?.fileIds)
  const folderIds = strings(body?.folderIds)
  const total = fileIds.length + folderIds.length
  if (!total || total > MAX_ITEMS || !isGoogleId(body?.googleFolderId)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.invalidRequest') }, { status: 400 })
  }
  try {
    const out = await saveToGoogle(actor, { fileIds, folderIds, googleFolderId: body.googleFolderId }, reqMeta(request))
    await auditWorkspace(request, actor.adminId, 'export', `Saved ${out.files} file(s) to Google Drive`, { files: out.files, folders: out.folders })
    return NextResponse.json(out)
  } catch (err) {
    return workspaceFailure(err, 'Save to Google Drive')
  }
}
