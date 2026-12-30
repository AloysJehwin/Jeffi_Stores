// @vitest-environment node
//
// DB-backed (jeffi_test): erasing a contact on real tables. Only the storage is made up.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const h = vi.hoisted(() => ({ del: vi.fn(async (_key: string) => {}) }))
vi.mock('@/lib/vault/storage', async original => ({ ...(await original<typeof import('@/lib/vault/storage')>()), getStorageDriver: () => ({ delete: h.del }) }))

describe.skipIf(!API_DB_ENABLED)('erasing a contact (real DB)', () => {
  let cp: any
  let erase: typeof import('@controller/lib/outreach/erase')
  let kept: typeof import('@controller/lib/outreach/reply-files')
  const tag = crypto.randomBytes(3).toString('hex')
  const one = async (sql: string, args: unknown[]) => (await cp.query(sql, args)).rows[0].id as string
  const contact = (n: number) => one(`INSERT INTO outreach_contacts (program, phone, business_name, status, source) VALUES ('showcase-offer', $1, 'Apitest', 'new', $2) RETURNING id`, [`+9198${String((parseInt(tag, 16) + n) % 1e8).padStart(8, '0')}`, `apitest-${tag}`])
  const folder = (contactId: string) => one(`INSERT INTO drive_folders (name, visibility, system_key) VALUES ($1, 'private', $2) RETURNING id`, [`Apitest ${tag}`, `outreach:${contactId}`])
  const file = (folderId: string, key: string) =>
    one(`INSERT INTO drive_files (folder_id, name, mime_type, kind, size_bytes, storage_key, source) VALUES ($1, 'photo.jpg', 'image/jpeg', 'image', 10, $2, 'whatsapp') RETURNING id`, [folderId, `apitest-${tag}/${key}`])
  const left = async (table: string, column: string, id: string) => (await cp.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${column} = $1`, [id])).rows[0].n

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    erase = await import('@controller/lib/outreach/erase')
    kept = await import('@controller/lib/outreach/reply-files')
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })
  beforeEach(() => void h.del.mockReset().mockResolvedValue(undefined))
  afterAll(async () => {
    await cp.query(`DELETE FROM drive_files WHERE storage_key LIKE $1`, [`apitest-${tag}/%`])
    await cp.query(`DELETE FROM drive_folders WHERE name = $1`, [`Apitest ${tag}`])
    await cp.query(`DELETE FROM outreach_contacts WHERE source = $1`, [`apitest-${tag}`])
    await cp.query(`DELETE FROM workflows WHERE slug = ANY($1::text[])`, [[`apitest-${tag}`, `apitest-old-${tag}`]])
    await endPool()
  })

  it('leaves no row of the contact, its site and its runs', async () => {
    const c = await contact(1)
    const site = await one(`INSERT INTO showcase_sites (owner_id, slug) VALUES ($1, $2) RETURNING id`, [crypto.randomUUID(), `apitest-${tag}`])
    await cp.query(`UPDATE outreach_contacts SET showcase_site_id = $2 WHERE id = $1`, [c, site])
    await cp.query(`INSERT INTO outreach_messages (contact_id, direction, body) VALUES ($1, 'in', 'hello')`, [c])
    await cp.query(`INSERT INTO outreach_events (contact_id, kind) VALUES ($1, 'whatsapp_in')`, [c])
    await cp.query(`INSERT INTO outreach_calls (contact_id, status, ended_at) VALUES ($1, 'completed', now())`, [c])
    await cp.query(`INSERT INTO showcase_translations (site_id, locale, content_hash) VALUES ($1, 'ta', 'h')`, [site])
    const flow = await one(`INSERT INTO workflows (slug, name) VALUES ($1, 'Apitest') RETURNING id`, [`apitest-${tag}`])
    const version = await one(`INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, 1, '{"nodes": [], "edges": []}'::jsonb) RETURNING id`, [flow])
    const run = await one(`INSERT INTO workflow_runs (workflow_id, version_id, subject_type, subject_id) VALUES ($1, $2, 'contact', $3) RETURNING id`, [flow, version, c])
    await cp.query(`INSERT INTO workflow_steps (run_id, node_id, node_type, status) VALUES ($1, 'n', 'x', 'ok')`, [run])

    expect(await erase.eraseContact(c, 'apitest')).toMatchObject({ siteDeleted: true })
    for (const [table, column, id] of [
      ['outreach_contacts', 'id', c], ['outreach_messages', 'contact_id', c], ['outreach_events', 'contact_id', c], ['outreach_calls', 'contact_id', c],
      ['showcase_sites', 'id', site], ['showcase_translations', 'site_id', site], ['workflow_runs', 'id', run], ['workflow_steps', 'run_id', run],
    ]) expect([table, await left(table, column, id)]).toEqual([table, 0])
  })

  it('runs past their keeping time go with their steps, others stay', async () => {
    const flow = await one(`INSERT INTO workflows (slug, name) VALUES ($1, 'Apitest') RETURNING id`, [`apitest-old-${tag}`])
    const version = await one(`INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, 1, '{"nodes": [], "edges": []}'::jsonb) RETURNING id`, [flow])
    const run = async (days: number) => {
      const id = await one(
        `INSERT INTO workflow_runs (workflow_id, version_id, subject_type, subject_id, status, finished_at) VALUES ($1, $2, 'contact', $4, 'completed', now() - make_interval(days => $3)) RETURNING id`,
        [flow, version, days, crypto.randomUUID()]
      )
      await cp.query(`INSERT INTO workflow_steps (run_id, node_id, node_type, status) VALUES ($1, 'n', 'x', 'ok')`, [id])
      return id
    }
    const old = await run(4000)
    const fresh = await run(0)
    expect((await (await import('@controller/lib/outreach/workflows/retention')).cleanupWorkflowData({ force: true }))!.runs).toBeGreaterThanOrEqual(1)
    expect([await left('workflow_runs', 'id', old), await left('workflow_steps', 'run_id', old)]).toEqual([0, 0])
    expect([await left('workflow_runs', 'id', fresh), await left('workflow_steps', 'run_id', fresh)]).toEqual([1, 1])
  })

  it('a file that arrives while the files are erased finds no folder', async () => {
    const c = await contact(2)
    const f = await folder(c)
    await file(f, 'first')
    let late: Promise<unknown> | undefined
    h.del.mockImplementation(async () => {
      late ??= file(f, 'late').then(() => 'stored', e => e.code)
      await new Promise(done => setTimeout(done, 100))
    })
    expect(await erase.eraseContact(c, 'apitest')).toMatchObject({ files: 1 })
    expect(await late).toBe('23503')
    expect((await cp.query(`SELECT 1 FROM drive_files WHERE storage_key LIKE $1`, [`apitest-${tag}/%`])).rowCount).toBe(0)
  })

  it('files the storage would not delete stay listed, and the clean-up gets them later', async () => {
    const c = await contact(3)
    const f = await folder(c)
    const id = await file(f, 'kept')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.del.mockRejectedValueOnce(new Error('storage down'))
    expect(await erase.eraseContact(c, 'apitest')).toMatchObject({ files: 0 })
    expect([await left('outreach_contacts', 'id', c), await left('drive_files', 'id', id)]).toEqual([0, 1])
    expect(await kept.eraseLeftFiles()).toBeGreaterThanOrEqual(1)
    expect([await left('drive_files', 'id', id), await left('drive_folders', 'id', f)]).toEqual([0, 0])
  })
})
