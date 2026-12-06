import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { formFile, readForm } from '@/lib/shared/form-file'
import { IMPORT_MAX_BYTES } from '@/lib/import/file-check'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { getProgram } from '@controller/lib/outreach/programs/_registry'
import { listLists } from '@controller/lib/outreach/lists'
import { createSheetList, importUpload, ImportError } from '@controller/lib/outreach/import'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

const DEFAULT_PROGRAM = 'showcase-offer'

export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const program = req.nextUrl.searchParams.get('program') || DEFAULT_PROGRAM
  if (!getProgram(program)) return NextResponse.json({ error: await controllerApi('unknownProgram') }, { status: 404 })
  try {
    return NextResponse.json({ lists: await listLists(program) })
  } catch (e) {
    return serverError(e)
  }
}

const SheetSchema = z.object({
  program: z.string().default(DEFAULT_PROGRAM),
  name: z.string().trim().min(1).max(120),
  sheetUrl: z.string().trim().min(1).max(500),
  sheetTitle: z.string().trim().max(120).optional(),
})

const UUID = /^[0-9a-f-]{36}$/i
const Mapping = z.record(z.string(), z.string().trim().max(200))
const AgentSheetSchema = z.object({
  name: z.string().trim().min(1).max(120),
  agentId: z.string().uuid().nullable().optional(),
  sheetUrl: z.string().trim().max(500).optional(),
  sheetTitle: z.string().trim().max(120).optional(),
  createTemplate: z.boolean().optional(),
  mapping: Mapping.optional(),
})

/** The agent field of an agent-owned upload: "" / "default" is the built-in Showcase agent. Undefined: an older client. */
function agentField(v: FormDataEntryValue | null | undefined): string | null | undefined | 'bad' {
  if (v === null || v === undefined) return undefined
  const t = String(v).trim()
  if (!t || t === 'default') return null
  return UUID.test(t) ? t : 'bad'
}

// POST multipart (file + name [+ program]) → import a CSV/XLSX; POST JSON { name, sheetUrl } → a Sheet-backed list, synced now.
// With agent_id (multipart, + optional mapping JSON) or agentId / createTemplate (JSON, + optional mapping) the list belongs to that agent (null / "default": the built-in Showcase agent).
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  try {
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const declared = Number(req.headers.get('content-length'))
      if (declared > IMPORT_MAX_BYTES + 64 * 1024) return NextResponse.json({ error: await controllerApi('fileIsLargerThan15MbSplit') }, { status: 413 })
      const form = await readForm(req, 'admin/ecom/outreach/lists')
      const file = formFile(form, 'file', 'admin/ecom/outreach/lists')
      if (!file) return NextResponse.json({ error: await controllerApi('noFileReceivedChooseAXlsxOr') }, { status: 400 })
      const agent = agentField(form?.get('agent_id'))
      if (agent === 'bad') return NextResponse.json({ error: await controllerApi('invalidAgentId') }, { status: 400 })
      if (agent !== undefined) {
        const name = String(form?.get('name') || file.name || '').trim().slice(0, 120)
        if (!name) return NextResponse.json({ error: await controllerApi('nameIsRequired') }, { status: 400 })
        let mapping: unknown = {}
        const rawMap = form?.get('mapping')
        if (rawMap) {
          try {
            mapping = JSON.parse(String(rawMap))
          } catch {
            return NextResponse.json({ error: 'mapping must be JSON: { "<field>": "<column header>" }' }, { status: 400 })
          }
        }
        const m = Mapping.safeParse(mapping)
        if (!m.success) return NextResponse.json({ error: firstIssue(m.error) }, { status: 400 })
        const { importMappedUpload } = await import('@controller/lib/outreach/list-sync')
        return NextResponse.json(await importMappedUpload({ skillId: agent, name, fileName: file.name || 'list.csv', buf: Buffer.from(await file.arrayBuffer()), mapping: m.data, actor: admin }), { status: 201 })
      }
      const program = String(form?.get('program') || DEFAULT_PROGRAM)
      if (!getProgram(program)) return NextResponse.json({ error: await controllerApi('unknownProgram') }, { status: 404 })
      const name = String(form?.get('name') || file.name || '').trim().slice(0, 120)
      if (!name) return NextResponse.json({ error: await controllerApi('nameIsRequired') }, { status: 400 })
      const out = await importUpload({ program, name, fileName: file.name || 'contacts.csv', buf: Buffer.from(await file.arrayBuffer()), actor: admin })
      return NextResponse.json(out, { status: 201 })
    }
    const body = await req.json().catch(() => null)
    if (body && typeof body === 'object' && ('agentId' in body || 'createTemplate' in body)) {
      const a = AgentSheetSchema.safeParse(body)
      if (!a.success) return NextResponse.json({ error: firstIssue(a.error) }, { status: 400 })
      if (!a.data.createTemplate && !a.data.sheetUrl) return NextResponse.json({ error: 'sheetUrl: paste the sheet link, or choose to create a template sheet' }, { status: 400 })
      const { connectSheetList } = await import('@controller/lib/outreach/list-sync')
      return NextResponse.json(await connectSheetList({ skillId: a.data.agentId ?? null, name: a.data.name, sheetUrl: a.data.sheetUrl, sheetTitle: a.data.sheetTitle, createTemplate: a.data.createTemplate, mapping: a.data.mapping, actor: admin }), { status: 201 })
    }
    const parsed = SheetSchema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
    if (!getProgram(parsed.data.program)) return NextResponse.json({ error: await controllerApi('unknownProgram') }, { status: 404 })
    return NextResponse.json(await createSheetList({ ...parsed.data, actor: admin }), { status: 201 })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
