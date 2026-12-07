import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { formFile, readForm } from '@/lib/shared/form-file'
import { IMPORT_MAX_BYTES } from '@/lib/import/file-check'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { ImportError } from '@controller/lib/outreach/import'
import { previewFile, previewSheet } from '@controller/lib/outreach/list-sync'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

const UUID = /^[0-9a-f-]{36}$/i
const Mapping = z.record(z.string(), z.string().trim().max(200))
const SheetBody = z.object({ agentId: z.string().uuid().nullable().optional(), sheetUrl: z.string().trim().min(1).max(500), sheetTitle: z.string().trim().max(120).optional(), mapping: Mapping.optional() })

// POST multipart { file, agent_id ("" / "default" = built-in Showcase), mapping? JSON } or JSON { agentId, sheetUrl, sheetTitle?, mapping? }
// → { spec, preview: { headers, mapping, missing, total, valid, invalid, duplicates, existing, rows, errors } }. Writes nothing.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const declared = Number(req.headers.get('content-length'))
      if (declared > IMPORT_MAX_BYTES + 64 * 1024) return NextResponse.json({ error: await controllerApi('fileIsLargerThan15MbSplit') }, { status: 413 })
      const form = await readForm(req, 'admin/ecom/outreach/lists/preview')
      const file = formFile(form, 'file', 'admin/ecom/outreach/lists/preview')
      if (!file) return NextResponse.json({ error: await controllerApi('noFileReceivedChooseAXlsxOr') }, { status: 400 })
      const a = String(form?.get('agent_id') ?? '').trim()
      if (a && a !== 'default' && !UUID.test(a)) return NextResponse.json({ error: await controllerApi('invalidAgentId') }, { status: 400 })
      let raw: unknown = {}
      const rawMap = form?.get('mapping')
      if (rawMap) {
        try {
          raw = JSON.parse(String(rawMap))
        } catch {
          return NextResponse.json({ error: 'mapping must be JSON' }, { status: 400 })
        }
      }
      const mapping = Mapping.safeParse(raw)
      if (!mapping.success) return NextResponse.json({ error: firstIssue(mapping.error) }, { status: 400 })
      const { spec, preview } = await previewFile(a && a !== 'default' ? a : null, Buffer.from(await file.arrayBuffer()), file.name || 'list.csv', mapping.data)
      const { inputs: _i, ...slim } = spec
      return NextResponse.json({ spec: slim, preview })
    }
    const body = SheetBody.safeParse(await req.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: firstIssue(body.error) }, { status: 400 })
    const { spec, preview, check } = await previewSheet(body.data.agentId ?? null, body.data.sheetUrl, body.data.sheetTitle, body.data.mapping)
    const { inputs: _i, ...slim } = spec
    return NextResponse.json({ spec: slim, preview, sheet: check })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
