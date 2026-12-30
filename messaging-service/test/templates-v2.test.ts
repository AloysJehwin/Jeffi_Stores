import { describe, it, expect, vi } from 'vitest'
import {
  listFamilies, listTemplates, listTemplatesWithDefaults, findBySlug, findBySlugWithDefaults,
  findPlatformBySlug, findById, listVersions, liveVersion, upsertTemplate, publishVersion,
  archiveTemplate, setApprovalStatus, setInStores, toApi, isStandard, flagshipFamily, PLATFORM_TENANT_ID,
} from '../src/templates-v2'

// A fake pg executor: route(sql) returns the rows for a query matched by substring.
function exec(route: (sql: string, params: any[]) => any[] | undefined) {
  const query = vi.fn(async (sql: string, params: any[] = []) => ({ rows: route(sql, params) ?? [], rowCount: (route(sql, params) ?? []).length }))
  return { query }
}

const tmpl = (over: any = {}) => ({
  id: 't1', family_id: 'f1', tenant_id: 'ten1', channel: 'email', current_variant_id: 'v1', status: 'active', ...over,
})

describe('templates-v2 reads', () => {
  it('listFamilies / listTemplates pass the space + filters through', async () => {
    const e = exec(sql => sql.includes('FROM template_family') ? [{ id: 'f1', slug: 's', name: 'N' }] : sql.includes('FROM template t') ? [tmpl()] : [])
    expect(await listFamilies(e as any, 'ten1', 'email', 'orders', 'api')).toEqual([{ id: 'f1', slug: 's', name: 'N' }])
    expect(e.query.mock.calls[0][1]).toEqual(['ten1', 'email', 'orders', 'api'])
    await listTemplates(e as any, 'ten1', undefined, 'store', true)
    expect(e.query.mock.calls[1][1]).toEqual(['ten1', null, 'store', true])
  })

  it('findBySlug walks family→template→variant→version, honoring current_variant_id fallback', async () => {
    const e = exec(sql => {
      if (sql.includes('FROM template_family WHERE tenant_id')) return [{ id: 'f1', slug: 'welcome', tenant_id: 'ten1' }]
      if (sql.includes('FROM template WHERE family_id')) return [tmpl({ current_variant_id: 'v9' })]
      if (sql.includes('template_variant WHERE template_id')) return [] // no locale match
      if (sql.includes('template_variant WHERE id=$1')) return [{ id: 'v9', current_version_id: 'ver9' }]
      if (sql.includes('template_version WHERE id=$1')) return [{ id: 'ver9', body: 'hi' }]
      return []
    })
    const t = await findBySlug(e as any, 'ten1', 'email', 'welcome')
    expect(t?.variant.id).toBe('v9')
    expect(t?.version?.body).toBe('hi')
  })

  it('findBySlug returns null when family or template is missing', async () => {
    expect(await findBySlug(exec(() => []) as any, 'ten1', 'email', 'nope')).toBeNull()
    const noTemplate = exec(sql => sql.includes('template_family') ? [{ id: 'f1' }] : [])
    expect(await findBySlug(noTemplate as any, 'ten1', 'email', 's')).toBeNull()
  })

  it('findById reads by template id, returns a null variant when none exists', async () => {
    const e = exec(sql => {
      if (sql.includes('FROM template WHERE id=$1')) return [tmpl({ current_variant_id: null })]
      if (sql.includes('template_family WHERE id=$1')) return [{ id: 'f1', space: 'store' }]
      return [] // no variant
    })
    const t = await findById(e as any, 'ten1', 't1')
    expect(t?.variant).toBeNull()
    expect(t?.version).toBeNull()
  })

  it('listVersions and liveVersion target the right rows', async () => {
    const e = exec(sql => sql.includes('ORDER BY version DESC') ? [{ version: 3 }, { version: 2 }] : [])
    expect(await listVersions(e as any, 'v1')).toHaveLength(2)
    const e2 = exec(() => [{ id: 'verX', provider_ref: 'HX1' }])
    expect((await liveVersion(e2 as any, 'v1', 'HX1'))?.id).toBe('verX')
  })
})

describe('listTemplatesWithDefaults (tenant shadows platform)', () => {
  const plat = { tenant: null as any, platform: null as any }

  it('flagship admin: the stores\' standards read as platform, its own (flagship_only) rows as its own', async () => {
    const own = exec(() => [
      { slug: 'a', channel: 'email', name: 'A', tags: [], flagship_only: false, stores: 'published' },
      { slug: 'mine', channel: 'sms', name: 'Mine', tags: [], flagship_only: true, stores: 'published' },
      { slug: 'kept', channel: 'sms', name: 'Kept', tags: [], flagship_only: false, stores: 'private' },
    ])
    const r = await listTemplatesWithDefaults({ tenant: own, platform: own } as any, PLATFORM_TENANT_ID)
    expect(r.map((x: any) => [x.slug, x.source, x.standard])).toEqual([['a', 'platform', true], ['mine', 'tenant', false]])
    expect(String(own.query.mock.calls[0][0])).toContain('f.flagship_only')
    // the controller's pickers: what it keeps from the stores too
    const every = await listTemplatesWithDefaults({ tenant: own, platform: own } as any, PLATFORM_TENANT_ID, undefined, 'store', { every: true })
    expect(every.map((x: any) => x.slug)).toEqual(['a', 'mine', 'kept'])
  })

  it('master: every standard with its mark, the flagship\'s own rows are excluded in SQL', async () => {
    const own = exec(() => [
      { slug: 'a', channel: 'email', name: 'A', tags: [], stores: 'published', published_at: null },
      { slug: 'b', channel: 'email', name: 'B', tags: [], stores: 'private', published_at: null },
      { slug: 'c', channel: 'email', name: 'C', tags: [], stores: 'withdrawn', published_at: null },
    ])
    const r = await listTemplatesWithDefaults({ tenant: own, platform: own } as any, PLATFORM_TENANT_ID, 'email', 'store', { master: true })
    expect(r[0]).toEqual({ slug: 'a', channel: 'email', name: 'A', tags: [], in_stores: true, source: 'platform', standard: true })
    expect(r.map((x: any) => [x.slug, x.in_stores])).toEqual([['a', true], ['b', false], ['c', false]])
    expect(String(own.query.mock.calls[0][0])).toContain('f.flagship_only=false')
  })

  it('flagship in the api space is unchanged: its rows, source=platform, never standard', async () => {
    const own = exec(() => [{ slug: 'a', channel: 'email', name: 'A', tags: [] }])
    const r = await listTemplatesWithDefaults({ tenant: own, platform: own } as any, PLATFORM_TENANT_ID, undefined, 'api')
    expect(r).toEqual([{ slug: 'a', channel: 'email', name: 'A', tags: [], source: 'platform', standard: false }])
    expect(String(own.query.mock.calls[0][0])).not.toContain('flagship_only')
  })

  it('a store sees the standards and only its own non-standard rows: a standard wins over a fork', async () => {
    const tenant = exec(() => [
      { slug: 'order', channel: 'email', name: 'Order (custom)', tags: ['page:order'] },
      { slug: 'mine', channel: 'email', name: 'Mine', tags: [] },
    ])
    const platform = exec(() => [
      { slug: 'order', channel: 'email', name: 'Order', tags: ['page:order'], stores: 'published' },
      { slug: 'welcome', channel: 'email', name: 'Welcome', tags: [], stores: 'published' },
    ])
    const r = await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1')
    expect(r.map((x: any) => [x.name, x.source, x.standard])).toEqual([
      ['Mine', 'tenant', false],
      ['Order', 'platform', true],
      ['Welcome', 'platform', true],
    ])
    // the platform defaults never include the flagship's own rows; the tenant query never names the column
    expect(String(platform.query.mock.calls[0][0])).toContain('f.flagship_only=false')
    expect(String(tenant.query.mock.calls[0][0])).not.toContain('flagship_only')
    // nor the mark, which a store's database may lack; and no store reads it
    expect(String(platform.query.mock.calls[0][0])).toContain('t.stores')
    expect(String(tenant.query.mock.calls[0][0])).not.toContain('t.stores')
    expect(r.some((x: any) => 'stores' in x || 'in_stores' in x)).toBe(false)
  })

  it('a store lists only what is marked for the stores: a private slug is free for its own, a taken-back one hides its old fork as before', async () => {
    const tenant = exec(() => [
      { slug: 'diwali', channel: 'email', name: 'Our Diwali', tags: [] },
      { slug: 'order', channel: 'email', name: 'Old fork', tags: [] },
    ])
    const platform = exec(() => [
      { slug: 'diwali', channel: 'email', name: 'Controller Diwali', tags: [], stores: 'private' },
      { slug: 'order', channel: 'email', name: 'Order', tags: [], stores: 'withdrawn' },
      { slug: 'welcome', channel: 'email', name: 'Welcome', tags: [], stores: 'published' },
    ])
    expect((await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1')).map((x: any) => x.name)).toEqual(['Our Diwali', 'Welcome'])
    // API customers: their own rows always, of the defaults the marked ones
    expect((await listTemplatesWithDefaults({ tenant: exec(() => []), platform } as any, 'ten1', undefined, 'api')).map((x: any) => x.name)).toEqual(['Welcome'])
  })

  it('a standard given to the stores later leaves a store\'s older template of that slug in place', async () => {
    const platform = exec(() => [{ slug: 'diwali', channel: 'email', name: 'Shared Diwali', tags: [], stores: 'published', published_at: '2026-12-30T00:00:00Z' }])
    const tenant = exec(() => [{ slug: 'diwali', channel: 'email', name: 'Our Diwali', tags: [] }])
    expect((await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1')).map((x: any) => [x.name, x.standard])).toEqual([['Our Diwali', false]])
    expect((await listTemplatesWithDefaults({ tenant: exec(() => []), platform } as any, 'ten1')).map((x: any) => [x.name, x.standard])).toEqual([['Shared Diwali', true]])
  })

  it('api space: tenant shadows the platform default as before, a row with no tags inherits its default tags; ?tag filters', async () => {
    const tenant = exec(() => [{ slug: 'order', channel: 'email', name: 'Order (custom)', tags: [] }])
    const platform = exec(() => [
      { slug: 'order', channel: 'email', name: 'Order', tags: ['page:order'], stores: 'published' },
      { slug: 'welcome', channel: 'email', name: 'Welcome', tags: [], stores: 'published' },
    ])
    const all = await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1', undefined, 'api')
    expect(all.map((x: any) => [x.name, x.source, x.standard])).toEqual([['Order (custom)', 'tenant', false], ['Welcome', 'platform', false]])
    expect(String(platform.query.mock.calls[0][0])).toContain('f.flagship_only=false')
    const kept = await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1', undefined, 'api', { tag: 'page:order' })
    expect(kept).toHaveLength(1)
    expect((kept[0] as any).tags).toEqual(['page:order'])
    expect(await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1', undefined, 'api', { tag: 'page:checkout' })).toEqual([])
  })

  it('?tag filters the store list too', async () => {
    const platform = exec(() => [{ slug: 'order', channel: 'email', name: 'O', tags: ['page:order'], stores: 'published' }, { slug: 'w', channel: 'email', name: 'W', tags: [], stores: 'published' }])
    const r = await listTemplatesWithDefaults({ tenant: exec(() => []), platform } as any, 'ten1', undefined, 'store', { tag: 'page:order' })
    expect(r.map((x: any) => x.slug)).toEqual(['order'])
  })

  it('a tenant DB missing the tables (42P01) yields the platform defaults only', async () => {
    const tenant = { query: vi.fn(async () => { throw Object.assign(new Error('no table'), { code: '42P01' }) }) }
    const platform = exec(() => [{ slug: 'welcome', channel: 'email', name: 'W', tags: [], stores: 'published' }])
    const r = await listTemplatesWithDefaults({ tenant, platform } as any, 'ten1')
    expect(r.map((x: any) => x.source)).toEqual(['platform'])
  })

  it('a non-42P01 error from the tenant pool propagates', async () => {
    const tenant = { query: vi.fn(async () => { throw new Error('boom') }) }
    await expect(listTemplatesWithDefaults({ tenant, platform: tenant } as any, 'ten1')).rejects.toThrow('boom')
  })
})

describe('findBySlugWithDefaults / findPlatformBySlug', () => {
  it('returns the tenant copy when it exists', async () => {
    const tenant = exec(sql => {
      if (sql.includes('template_family')) return [{ id: 'f1', slug: 's', tenant_id: 'ten1' }]
      if (sql.includes('FROM template WHERE')) return [tmpl()]
      if (sql.includes('template_variant WHERE template_id')) return [{ id: 'v1', current_version_id: null }]
      return []
    })
    const t = await findBySlugWithDefaults({ tenant, platform: exec(() => []) } as any, 'ten1', 'email', 's')
    expect(t?.template.id).toBe('t1')
  })

  it('falls back to the platform default when the tenant has none', async () => {
    const tenant = exec(() => []) // no family
    const platform = exec(sql => {
      if (sql.includes('template_family')) return [{ id: 'pf', slug: 's', tenant_id: PLATFORM_TENANT_ID }]
      if (sql.includes('FROM template WHERE')) return [tmpl({ id: 'pt', current_variant_id: 'pv' })]
      if (sql.includes('template_variant WHERE template_id')) return [{ id: 'pv', current_version_id: null }]
      return []
    })
    const t = await findBySlugWithDefaults({ tenant, platform } as any, 'ten1', 'email', 's')
    expect(t?.template.id).toBe('pt')
    // findPlatformBySlug always uses the platform pool
    const p = await findPlatformBySlug({ tenant, platform } as any, 'email', 's')
    expect(p?.template.id).toBe('pt')
  })

  const famRoute = (tenantId: string, flagshipOnly = false, mark: any = {}) => (sql: string) => {
    if (sql.includes('template_family')) return [{ id: 'f-' + tenantId.slice(0, 3), slug: 's', tenant_id: tenantId, space: 'store', flagship_only: flagshipOnly }]
    if (sql.includes('FROM template WHERE')) return [tmpl({ id: 'tpl-' + tenantId.slice(0, 3), current_variant_id: 'v1', ...mark })]
    if (sql.includes('template_variant WHERE template_id')) return [{ id: 'v1', current_version_id: null }]
    return []
  }

  it('store space: the standard wins over the store\'s own fork of the same slug+channel', async () => {
    const tenant = exec(famRoute('ten1'))
    const platform = exec(famRoute(PLATFORM_TENANT_ID))
    const t = await findBySlugWithDefaults({ tenant, platform } as any, 'ten1', 'email', 's')
    expect(t?.template.id).toBe('tpl-000')
    expect(tenant.query).not.toHaveBeenCalled()
    expect(String(platform.query.mock.calls[0][0])).toContain('flagship_only=false')
  })

  it('a private standard does not exist for a store or an API customer, only for the platform itself', async () => {
    const platform = exec(famRoute(PLATFORM_TENANT_ID, false, { stores: 'private' }))
    const none = { tenant: exec(() => []), platform } as any
    expect(await findBySlugWithDefaults(none, 'ten1', 'email', 's')).toBeNull()
    expect(await findBySlugWithDefaults(none, 'ten1', 'email', 's', 'en', 'api')).toBeNull()
    expect(await findPlatformBySlug(none, 'email', 's')).toBeNull()
    expect((await findBySlugWithDefaults({ tenant: exec(famRoute('ten1')), platform } as any, 'ten1', 'email', 's'))?.template.id).toBe('tpl-ten')
    expect((await findBySlugWithDefaults({ tenant: platform, platform } as any, PLATFORM_TENANT_ID, 'email', 's'))?.template.id).toBe('tpl-000')
  })

  it('one taken back from the stores still sends; one given later lets a store\'s older template go first', async () => {
    const tenant = exec(famRoute('ten1'))
    const back = exec(famRoute(PLATFORM_TENANT_ID, false, { stores: 'withdrawn', published_at: null }))
    expect((await findBySlugWithDefaults({ tenant, platform: back } as any, 'ten1', 'email', 's'))?.template.id).toBe('tpl-000')
    const later = exec(famRoute(PLATFORM_TENANT_ID, false, { stores: 'published', published_at: '2026-12-30T00:00:00Z' }))
    expect((await findBySlugWithDefaults({ tenant, platform: later } as any, 'ten1', 'email', 's'))?.template.id).toBe('tpl-ten')
    expect((await findBySlugWithDefaults({ tenant: exec(() => []), platform: later } as any, 'ten1', 'email', 's'))?.template.id).toBe('tpl-000')
  })

  it('api space: the tenant copy still wins; the platform fallback skips flagship-only rows', async () => {
    const tenant = exec(famRoute('ten1'))
    const platform = exec(famRoute(PLATFORM_TENANT_ID))
    expect((await findBySlugWithDefaults({ tenant, platform } as any, 'ten1', 'email', 's', 'en', 'api'))?.template.id).toBe('tpl-ten')
    const none = exec(() => [])
    await findBySlugWithDefaults({ tenant: none, platform } as any, 'ten1', 'email', 's', 'en', 'api')
    expect(platform.query.mock.calls.some(c => String(c[0]).includes('flagship_only=false'))).toBe(true)
  })

  it('flagship reads its own rows; the master skips flagship-only ones in SQL', async () => {
    const own = exec(famRoute(PLATFORM_TENANT_ID, true))
    const pools = { tenant: own, platform: own } as any
    expect((await findBySlugWithDefaults(pools, PLATFORM_TENANT_ID, 'email', 's'))?.family.flagship_only).toBe(true)
    expect(String(own.query.mock.calls[0][0])).not.toContain('flagship_only=false')
    own.query.mockClear()
    await findBySlugWithDefaults(pools, PLATFORM_TENANT_ID, 'email', 's', 'en', 'store', { master: true })
    expect(String(own.query.mock.calls[0][0])).toContain('flagship_only=false')
    own.query.mockClear()
    await findBySlugWithDefaults(pools, PLATFORM_TENANT_ID, 'email', 's', 'en', 'api', { master: true })
    expect(String(own.query.mock.calls[0][0])).not.toContain('flagship_only')
  })

  it('a 42P01 on the tenant pool is treated as no tenant copy', async () => {
    const tenant = { query: vi.fn(async () => { throw Object.assign(new Error('x'), { code: '42P01' }) }) }
    const platform = exec(() => [])
    expect(await findBySlugWithDefaults({ tenant, platform } as any, 'ten1', 'email', 's')).toBeNull()
  })
})

describe('standards helpers', () => {
  it('isStandard looks for a live store-space, non-flagship-only family+channel on the flagship pool', async () => {
    const platform = exec(() => [{ '?column?': 1 }])
    expect(await isStandard({ tenant: exec(() => []), platform } as any, 'sms', 'order_shipped')).toBe(true)
    const [sql, params] = platform.query.mock.calls[0]
    expect(String(sql)).toContain('flagship_only=false')
    expect(String(sql)).toContain("t.status <> 'archived'")
    expect(params).toEqual([PLATFORM_TENANT_ID, 'order_shipped', 'sms'])
    // A private one reserves no slug; one given later never takes over a template a store already has.
    expect(String(sql)).toContain("t.stores <> 'private'")
    expect(String(sql)).not.toContain('published_at')
    await isStandard({ tenant: null, platform } as any, 'sms', 'order_shipped', true)
    expect(String(platform.query.mock.calls[1][0])).toContain('t.published_at IS NULL')
    expect(await isStandard({ tenant: null, platform: exec(() => []) } as any, 'sms', 'x')).toBe(false)
  })

  it('flagshipFamily reads the flag for a slug', async () => {
    const platform = exec(() => [{ id: 'f1', flagship_only: true }])
    expect(await flagshipFamily({ tenant: null, platform } as any, 'mine')).toEqual({ id: 'f1', flagship_only: true })
    expect(platform.query.mock.calls[0][1]).toEqual([PLATFORM_TENANT_ID, 'mine'])
  })
})

describe('upsertTemplate', () => {
  // A fake pool.connect() → client that records BEGIN/COMMIT/ROLLBACK and serves rows by SQL.
  function pool(route: (sql: string, params: any[]) => any[] | undefined) {
    const log: string[] = []
    const client = {
      query: vi.fn(async (sql: string, params: any[] = []) => { log.push(sql.trim().split(/\s+/).slice(0, 2).join(' ')); return { rows: route(sql, params) ?? [], rowCount: 1 } }),
      release: vi.fn(),
    }
    return { connect: vi.fn(async () => client), client, log }
  }
  const baseRoute = (over: any = {}) => (sql: string) => {
    if (sql.includes('INSERT INTO template_family')) return [{ id: 'f1', slug: 's', name: 'N', tags: [] }]
    if (sql.includes('INSERT INTO template ')) return [tmpl({ current_variant_id: over.existingVariant ? 'v1' : null })]
    if (sql.includes('FROM template_variant WHERE template_id')) return over.existingVariant ? [over.existingVariant] : []
    if (sql.includes('INSERT INTO template_variant')) return [{ id: 'v1', current_version_id: null, ...over.variant }]
    if (sql.includes('COALESCE(MAX(version)')) return [{ max: over.maxV ?? 0 }]
    if (sql.includes('INSERT INTO template_version')) return [{ id: 'ver1', version: (over.maxV ?? 0) + 1, body: 'b', layout: 'store' }]
    return []
  }

  it('inserts family→template→variant→version, publishes, and commits', async () => {
    const p = pool(baseRoute())
    const r = await upsertTemplate(p as any, 'ten1', { slug: 's', channel: 'email', name: 'N', body: 'Hi {{name}}', subject: 'S {{x}}' })
    expect(r.version?.version).toBe(1)
    expect(p.log[0]).toBe('BEGIN')
    expect(p.log.at(-1)).toBe('COMMIT')
    expect(p.client.release).toHaveBeenCalled()
    // variables collected from subject + body
    const verInsert = p.client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO template_version'))!
    expect(verInsert[1]![6]).toEqual(expect.arrayContaining(['name', 'x']))
  })

  it('stores an SMS DLT template id in sms_dlt_template (route from category), removes it when emptied, and exposes it through toApi', async () => {
    const p = pool((sql, params) => sql.includes('FROM sms_dlt_template t') ? [{ dlt_template_id: 'T1', dlt_header: '', dlt_route: 'promotional', default_header: 'JEFFIS' }] : baseRoute()(sql))
    const r = await upsertTemplate(p as any, 'ten1', { slug: 's', channel: 'sms', name: 'N', category: 'marketing', body: 'b', dlt_template_id: ' T1 ' })
    const ins = p.client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO sms_dlt_template'))!
    expect(ins[1]).toEqual(['v1', 'T1', null, 'promotional', false])
    // A promotional template never borrows the store's default (service) header.
    expect(toApi({ ...r, version: null })).toMatchObject({ dlt_template_id: 'T1', dlt_header: '', dlt_route: 'promotional' })
    const svc = pool((sql, params) => sql.includes('FROM sms_dlt_template t') ? [{ dlt_template_id: 'T2', dlt_header: '', dlt_route: 'transactional', default_header: 'JEFFIS' }] : baseRoute()(sql))
    const s = await upsertTemplate(svc as any, 'ten1', { slug: 's', channel: 'sms', name: 'N', body: 'b', dlt_template_id: 'T2' })
    expect(toApi({ ...s, version: null })).toMatchObject({ dlt_template_id: 'T2', dlt_header: 'JEFFIS', dlt_route: 'transactional' })
    const q = pool(baseRoute())
    await upsertTemplate(q as any, 'ten1', { slug: 's', channel: 'sms', name: 'N', body: 'b', dlt_template_id: '' })
    expect(q.client.query.mock.calls.some(c => String(c[0]).includes('DELETE FROM sms_dlt_template'))).toBe(true)
    const keep = pool(baseRoute())
    await upsertTemplate(keep as any, 'ten1', { slug: 's', channel: 'sms', name: 'N', body: 'b' })
    expect(keep.client.query.mock.calls.some(c => String(c[0]).includes('sms_dlt_template') && !String(c[0]).includes('FROM sms_dlt_template t'))).toBe(false)
  })

  it('names flagship_only only when the flagship passes it (store DBs may lack the column)', async () => {
    const plain = pool(baseRoute())
    await upsertTemplate(plain as any, 'ten1', { slug: 's', channel: 'email', name: 'N', body: 'b' })
    const sqlOf = (p: any) => String(p.client.query.mock.calls.find((c: any) => String(c[0]).includes('INSERT INTO template_family'))![0])
    expect(sqlOf(plain)).not.toContain('flagship_only')
    const flag = pool(baseRoute())
    await upsertTemplate(flag as any, PLATFORM_TENANT_ID, { slug: 's', channel: 'email', name: 'N', body: 'b' }, 'store', { flagshipOnly: true })
    expect(sqlOf(flag)).toContain('flagship_only')
    const call = flag.client.query.mock.calls.find((c: any) => String(c[0]).includes('INSERT INTO template_family'))!
    expect(call[1]![7]).toBe(true)
  })

  it('makes a template with the mark it is given and names the mark only then', async () => {
    const sqlOf = (p: any) => p.client.query.mock.calls.find((c: any) => String(c[0]).includes('INSERT INTO template '))!
    const plain = pool(baseRoute())
    await upsertTemplate(plain as any, 'ten1', { slug: 's', channel: 'email', name: 'N', body: 'b' })
    expect(sqlOf(plain)[0]).not.toContain('stores')
    expect(sqlOf(plain)[1]).toEqual(['f1', 'ten1', 'email'])
    const kept = pool(baseRoute())
    await upsertTemplate(kept as any, PLATFORM_TENANT_ID, { slug: 's', channel: 'email', name: 'N', body: 'b' }, 'store', { stores: 'private' })
    expect(sqlOf(kept)[1]).toEqual(['f1', PLATFORM_TENANT_ID, 'email', 'private'])
    // saving again keeps the mark; one deleted and made again starts over
    expect(sqlOf(kept)[0]).toContain("stores=CASE WHEN template.status='archived' THEN EXCLUDED.stores ELSE template.stores END")
  })

  it('skips the publish UPDATE when publish:false', async () => {
    const p = pool(baseRoute())
    await upsertTemplate(p as any, 'ten1', { slug: 's', channel: 'email', name: 'N', body: 'b', publish: false })
    expect(p.client.query.mock.calls.some(c => String(c[0]).includes('SET current_version_id'))).toBe(false)
  })

  it('rejects a media_type change on an approved WhatsApp variant (409) and rolls back', async () => {
    const p = pool(baseRoute({ existingVariant: { id: 'v1', approval_status: 'approved', media_type: 'image' } }))
    await expect(upsertTemplate(p as any, 'ten1', { slug: 's', channel: 'whatsapp', name: 'N', body: 'b', media_type: 'video' }))
      .rejects.toMatchObject({ status: 409, code: 'media_type_locked' })
    expect(p.log.at(-1)).toBe('ROLLBACK')
    expect(p.client.release).toHaveBeenCalled()
  })
})

describe('templates-v2 writes', () => {
  it('publishVersion / archiveTemplate return whether a row changed', async () => {
    const hit = exec(() => []) ; (hit.query as any).mockResolvedValue({ rows: [], rowCount: 1 })
    expect(await publishVersion(hit as any, 'ten1', 'v1', 'ver1')).toBe(true)
    expect(await archiveTemplate(hit as any, 'ten1', 't1')).toBe(true)
    const miss = exec(() => []) ; (miss.query as any).mockResolvedValue({ rows: [], rowCount: 0 })
    expect(await publishVersion(miss as any, 'ten1', 'v1', 'ver1')).toBe(false)
    expect(await archiveTemplate(miss as any, 'ten1', 't1')).toBe(false)
  })

  it('setInStores marks a row of the platform only and says what it is now', async () => {
    const e = exec(() => [{ stores: 'published' }])
    expect(await setInStores(e as any, 't1', true)).toEqual({ stores: 'published' })
    expect(e.query.mock.calls[0][1]).toEqual(['t1', true, PLATFORM_TENANT_ID])
    expect(await setInStores(exec(() => []) as any, 'gone', false)).toBeUndefined()
  })

  it('setApprovalStatus patches the variant row', async () => {
    const e = exec(() => [])
    await setApprovalStatus(e as any, 'v1', { status: 'approved', raw: 'APPROVED', approvedAt: new Date(0) })
    expect(String(e.query.mock.calls[0][0])).toMatch(/approval_status=\$2/)
    expect(e.query.mock.calls[0][1]![1]).toBe('approved')
  })
})

describe('per-provider approval', () => {
  it('setApprovalStatus(…, aws) patches the aws_approval columns only', async () => {
    const e = exec(() => [])
    await setApprovalStatus(e as any, 'v1', { status: 'rejected', raw: 'REJECTED', reason: 'no' }, 'aws')
    const sql = String(e.query.mock.calls[0][0])
    expect(sql).toMatch(/aws_approval_status=\$2/)
    expect(sql).not.toMatch(/\bapproval_status=/)
  })

  it('liveVersion matches the ref column of the provider asked for', async () => {
    const e = exec(() => [{ id: 'verA' }])
    await liveVersion(e as any, 'v1', 'aws:s:en', 'aws')
    expect(String(e.query.mock.calls[0][0])).toMatch(/aws_ref=\$2/)
  })

  it('toApi exposes the aws ref and status, and flags a version without an aws ref when AWS has a live one', () => {
    const full = {
      family: { id: 'f1', slug: 's', name: 'N', tags: [] }, template: { id: 't1', channel: 'whatsapp', status: 'active' },
      variant: { locale: 'en', provider_ref: null, aws_ref: 'aws:s:en', aws_approval_status: 'approved', approval_status: 'unsubmitted' },
      version: { id: 'ver1', version: 2, body: 'b', variables: [], layout: 'store', created_at: new Date().toISOString(), provider_ref: null, aws_ref: null },
    }
    expect(toApi(full as any)).toMatchObject({ aws_ref: 'aws:s:en', aws_approval_status: 'approved', approval_status: 'unsubmitted', needs_resubmission: true })
  })
})

describe('toApi', () => {
  it('flattens a FullTemplate and flags needs_resubmission for an edited WA template', () => {
    const now = new Date().toISOString()
    const full = {
      family: { id: 'f1', slug: 's', name: 'N', category: 'c', description: 'd', tags: ['t'] },
      template: { id: 't1', channel: 'whatsapp', status: 'active' },
      variant: { locale: 'en', provider_ref: 'HX1', meta_category: 'UTILITY', media_type: 'image', approval_status: 'approved', approval_reason: null, review_status: 'approved', review_note: null, approved_version_id: 'ver0' },
      version: { id: 'ver1', version: 2, subject: null, body: 'b', blocks: null, blocks_format: 'wa-content', variables: [], layout: 'store', created_at: now, provider_ref: null },
    }
    const api = toApi(full as any)
    expect(api).toMatchObject({ id: 't1', slug: 's', channel: 'whatsapp', needs_resubmission: true })
    expect(api.current_version?.version).toBe(2)
    // no version → current_version null, review defaults applied
    const bare = toApi({ family: { id: 'f', tags: undefined }, template: { id: 't', channel: 'email' }, variant: null, version: null } as any)
    expect(bare.current_version).toBeNull()
    expect(bare.review_status).toBe('approved')
    expect(bare.tags).toEqual([])
    expect(bare.standard).toBe(false)
  })

  it('flags a store-space flagship-DB family as standard unless it is the flagship\'s own or in the api space', () => {
    const t = (family: any) => toApi({ family: { id: 'f', slug: 's', name: 'N', tags: [], ...family }, template: { id: 't', channel: 'email' }, variant: null, version: null } as any)
    expect(t({ tenant_id: PLATFORM_TENANT_ID, space: 'store', flagship_only: false }).standard).toBe(true)
    expect(t({ tenant_id: PLATFORM_TENANT_ID, flagship_only: undefined }).standard).toBe(true)
    expect(t({ tenant_id: PLATFORM_TENANT_ID, space: 'store', flagship_only: true }).standard).toBe(false)
    expect(t({ tenant_id: PLATFORM_TENANT_ID, space: 'api' }).standard).toBe(false)
    expect(t({ tenant_id: 'ten1', space: 'store' }).standard).toBe(false)
  })

  it('says of a standard whether the stores get it, and nothing of any other template', () => {
    const t = (stores: string, family: any = {}) => toApi({ family: { id: 'f', slug: 's', name: 'N', tags: [], tenant_id: PLATFORM_TENANT_ID, space: 'store', ...family }, template: { id: 't', channel: 'email', stores }, variant: null, version: null } as any)
    expect([t('published').in_stores, t('withdrawn').in_stores, t('private').in_stores]).toEqual([true, false, false])
    expect(t('published', { flagship_only: true }).in_stores).toBeUndefined()
    expect(t('published', { tenant_id: 'ten1' }).in_stores).toBeUndefined()
  })
})
