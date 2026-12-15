import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { ImportError } from '@controller/lib/outreach/import'
import { CampaignError } from './campaigns'
import type { Origin } from './datasets'
import { RuleError } from './segments'
import { CONTACT_FIELDS, PLATFORM_KINDS, type Mapping, type PlatformKind } from './types'

// Shared by the /api/controller/marketing/campaigns routes: the marketing scope (writes also need a fresh
// step-up), error mapping and paging.

export function marketingGuard(req: NextRequest, mode: 'read' | 'write'): Promise<ControllerSession | NextResponse> {
  return requireController(req, mode === 'write' ? 'marketing:write' : 'marketing:read')
}

export function failure(e: unknown, label: string): NextResponse {
  if (e instanceof ImportError || e instanceof CampaignError) return NextResponse.json({ error: e.message }, { status: e.status })
  if (e instanceof RuleError) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof Error && e.message === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  console.error(`[ecom-campaigns] ${label}:`, e)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

export const body = async (req: NextRequest): Promise<Record<string, any>> => {
  const b = await req.json().catch(() => null)
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {}
}

export function paging(req: NextRequest, max = 200): { limit: number; offset: number; q: string } {
  const s = req.nextUrl.searchParams
  const limit = Math.min(max, Math.max(1, Number(s.get('limit')) || 50))
  const offset = Math.max(0, Number(s.get('offset')) || 0)
  return { limit, offset, q: (s.get('q') ?? '').slice(0, 200) }
}

export const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const MAX_UPLOAD = 10 * 1024 * 1024

export function cleanMapping(v: unknown): Mapping | null {
  if (!v || typeof v !== 'object') return null
  const out: Mapping = {}
  for (const f of CONTACT_FIELDS) {
    const col = (v as Record<string, unknown>)[f]
    if (typeof col === 'string') out[f] = col.slice(0, 200)
  }
  return out
}

export interface OriginRequest {
  origin: Origin
  name: string
  mapping: Mapping | null
  defaultConsent: 'opted_in' | 'unknown'
}

/** A dataset source from the request: multipart { file, name, mapping (JSON), default_consent } or JSON { source, ... }. */
export async function originRequest(req: NextRequest): Promise<OriginRequest> {
  let f: Record<string, any>
  let origin: Origin
  if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await req.formData()
    const file = form.get('file')
    if (!file || typeof file === 'string') throw new ImportError('Choose a CSV or XLSX file.')
    if (file.size > MAX_UPLOAD) throw new ImportError('The file is over 10 MB.', 413)
    let mapping: unknown = null
    try {
      mapping = JSON.parse(String(form.get('mapping') ?? 'null'))
    } catch {
      mapping = null
    }
    f = { name: form.get('name'), mapping, default_consent: form.get('default_consent') }
    origin = { source: 'upload', fileName: file.name || 'upload.csv', buf: Buffer.from(await file.arrayBuffer()) }
  } else {
    f = await body(req)
    if (f.source === 'google_sheet') {
      const sheetUrl = typeof f.sheetUrl === 'string' ? f.sheetUrl.trim().slice(0, 500) : ''
      if (!sheetUrl) throw new ImportError('Paste the Google Sheet link.')
      origin = { source: 'google_sheet', sheetUrl, sheetTitle: typeof f.sheetTitle === 'string' && f.sheetTitle.trim() ? f.sheetTitle.trim().slice(0, 120) : null }
    } else if (f.source === 'platform') {
      if (!PLATFORM_KINDS.includes(f.kind)) throw new ImportError('Pick the platform data to pull.')
      origin = { source: 'platform', kind: f.kind as PlatformKind, listId: typeof f.listId === 'string' && UUID.test(f.listId) ? f.listId : null }
    } else if (f.source === 'manual') {
      const columns = Array.isArray(f.columns) ? f.columns.filter((c: unknown) => typeof c === 'string').map((c: string) => c.slice(0, 80)) : []
      origin = { source: 'manual', columns: columns.length ? columns : ['Name', 'Email', 'Phone', 'Company', 'City', 'Tags'] }
    } else throw new ImportError('Unknown source.')
  }
  return {
    origin,
    name: typeof f.name === 'string' ? f.name.trim().slice(0, 160) : '',
    mapping: cleanMapping(f.mapping),
    defaultConsent: f.default_consent === 'opted_in' ? 'opted_in' : 'unknown',
  }
}
