import { describe, it, expect, vi, beforeEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import { NextRequest } from 'next/server'
import { DEFAULT_DOCUMENT_NAMES } from '@jeffi/api-contracts'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ country: 'IN', isIndia: true, timeZone: 'Asia/Kolkata', fyStartMonth: 4 })) }))
const store = new Map<string, string>()
vi.mock('@/lib/shared/db', () => {
  const run = async (sql: string, p: any[] = []) => {
    if (sql.includes('INSERT INTO site_settings')) return store.set(p[0], p[1]), { rows: [] }
    return { rows: store.has(p[0]) ? [{ value: store.get(p[0]) }] : [] }
  }
  return { query: vi.fn(run), queryOne: vi.fn(async (sql: string, p?: any[]) => (await run(sql, p)).rows[0] ?? null) }
})

import { GET, PUT } from '@admin/app/api/(admin)/admin/settings/document-names/route'
import { storeFileName } from '@/lib/documents/file-name'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { logAdminAudit } from '@/lib/shared/admin-audit'

const as = (scopes: string[]) => vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes } as any)
const put = (body: unknown) => PUT(new NextRequest('http://localhost/api/admin/settings/document-names', { method: 'PUT', body: JSON.stringify(body) }))
const get = () => GET(new NextRequest('http://localhost/api/admin/settings/document-names'))

beforeEach(() => {
  vi.clearAllMocks()
  store.clear()
  store.set('business_name', 'Test Store')
})

describe('/api/admin/settings/document-names', () => {
  it('needs a session, settings:read to look and settings:write to change', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await get()).status).toBe(401)
    as(['orders:read'])
    expect((await get()).status).toBe(403)
    as(['settings:read'])
    expect(await (await get()).json()).toEqual({ names: DEFAULT_DOCUMENT_NAMES, timeZone: 'Asia/Kolkata', store: 'Test Store' })
    expect((await put(DEFAULT_DOCUMENT_NAMES)).status).toBe(403)
  })

  it('saves the rule, and the next download takes it', async () => {
    as(['settings:write', 'settings:read'])
    const names = { all: '{store} {document} {number}', date: 'dmy', kinds: { shipping_label: 'Parcel {number}' } }
    expect((await put(names)).status).toBe(200)
    expect(await storeFileName('packing_slip', { number: 'ORD-1' })).toBe('Test-Store Packing-slip ORD-1.pdf')
    expect(await storeFileName('shipping_label', { number: 'ORD-1' })).toBe('Parcel ORD-1.pdf')
    expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'document_names', diff: { document_names: { from: DEFAULT_DOCUMENT_NAMES, to: names } } }))
  })

  it('refuses a rule no file could carry', async () => {
    as(['settings:write'])
    for (const all of ['', 'invoice', '{phone}']) expect((await put({ ...DEFAULT_DOCUMENT_NAMES, all })).status).toBe(400)
    expect(store.has('document_names')).toBe(false)
  })
})

describe('every document takes its name from the rule', () => {
  // Not documents of the store: import templates, certificates, pictures, uploaded or foreign files, form parts.
  const OWN_NAME = [
    'data-source/template/', 'service-accounts/', 'products/[id]/ad-image/', 'admin/drive/', 'po-shipments.ts', 'document-service/src/server.ts',
    'lib/admin-agent/file-types.ts', 'lib/shared/s3.ts', 'lib/team-hub/uploads.ts', 'lib/vault/storage.ts',
    'marketplace/ajio-stock-route.ts', 'marketplace/catalog-routes.ts', 'marketplace/files-route.ts', 'marketplace/myntra-raw.ts',
  ]
  it('no other place writes a file name by hand', () => {
    const found = execFileSync('git', ['grep', '-lF', 'filename="', '--', 'admin-service/src/app/api', 'document-service/src', 'infra/shared/store-core/src/lib'], { encoding: 'utf8' }).split('\n').filter(Boolean)
    expect(found.filter(f => !OWN_NAME.some(o => f.includes(o)))).toEqual([])
  })
})
