import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { ImportError } from '@controller/lib/outreach/import'
import { agentListSpec, templateCsv, templateXlsx } from '@controller/lib/outreach/list-schema'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f-]{36}$/i

// GET ?agent=<id | default>&format=csv|xlsx → the agent's template: headers, one example row (the xlsx also has a Notes tab with required fields and allowed values).
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const agent = (req.nextUrl.searchParams.get('agent') || 'default').trim()
  const format = req.nextUrl.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv'
  if (agent !== 'default' && !UUID.test(agent)) return NextResponse.json({ error: await controllerApi('invalidAgentId') }, { status: 400 })
  try {
    const spec = await agentListSpec(agent === 'default' ? null : agent)
    const base = `${(spec.skillId ? spec.title : 'showcase').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'list'}-template`
    if (format === 'csv') {
      return new NextResponse(templateCsv(spec), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${base}.csv"` } })
    }
    return new NextResponse(new Uint8Array(templateXlsx(spec)), {
      headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${base}.xlsx"` },
    })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
