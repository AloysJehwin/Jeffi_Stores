import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { driveActor, reqMeta } from '@/lib/drive/http'
import { linkFolder, syncLink, syncNow, unlinkFolder } from '@/lib/google-workspace/sync'
import { isGoogleId } from '@/lib/google-workspace/types'
import { auditWorkspace, workspaceFailure } from '@/lib/google-workspace/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

type Params = { params: Promise<{ folderId: string }> }

// One of our folders <-> a Google Drive folder: GET the link, PUT to link, POST to sync now, DELETE to unlink.
export async function GET(request: NextRequest, { params }: Params) {
  const actor = await driveActor(request, 'drive:read')
  if (actor instanceof NextResponse) return actor
  try {
    return NextResponse.json({ link: await syncLink(actor, (await params).folderId) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return workspaceFailure(err, 'Google sync')
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const body = (await request.json().catch(() => null)) as { googleFolderId?: unknown } | null
  if (!isGoogleId(body?.googleFolderId) || body.googleFolderId === 'root') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.drive.chooseGoogleFolder') }, { status: 400 })
  }
  const { folderId } = await params
  try {
    const link = await linkFolder(actor, folderId, body.googleFolderId)
    await auditWorkspace(request, actor.adminId, 'update', 'Linked a folder to Google Drive', { folderId })
    return NextResponse.json({ link })
  } catch (err) {
    return workspaceFailure(err, 'Link folder')
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const { folderId } = await params
  try {
    const result = await syncNow(actor, folderId, reqMeta(request))
    await auditWorkspace(request, actor.adminId, 'update', 'Synced a folder with Google Drive', { folderId, pulled: result.pulled, pushed: result.pushed })
    return NextResponse.json(result)
  } catch (err) {
    return workspaceFailure(err, 'Sync')
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const actor = await driveActor(request, 'drive:write')
  if (actor instanceof NextResponse) return actor
  const { folderId } = await params
  try {
    await unlinkFolder(actor, folderId)
    await auditWorkspace(request, actor.adminId, 'update', 'Unlinked a folder from Google Drive', { folderId })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return workspaceFailure(err, 'Unlink')
  }
}
