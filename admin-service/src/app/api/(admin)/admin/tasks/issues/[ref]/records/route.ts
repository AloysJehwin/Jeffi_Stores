import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, parseData, queryOf, taskError, viewerOf } from '@/lib/tasks/api'
import { addRecord, removeRecord } from '@/lib/tasks/records'
import { RecordRefSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

/** Links a store record the caller can read; kind 'customer' sets the issue's customer. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, RecordRefSchema)
  if (!body.ok) return body.res
  try {
    await addRecord(admin.adminId, viewerOf(admin), (await params).ref, body.data)
    return NextResponse.json({ ok: true }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks record link')
  }
}

/** ?kind=&id= */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const q = await parseData(queryOf(request), RecordRefSchema)
  if (!q.ok) return q.res
  try {
    await removeRecord(admin.adminId, (await params).ref, q.data)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks record unlink')
  }
}
