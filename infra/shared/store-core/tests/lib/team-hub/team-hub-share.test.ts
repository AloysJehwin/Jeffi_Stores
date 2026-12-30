import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/pubsub', () => ({ publish: vi.fn(), subscribe: vi.fn(() => () => {}) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => 't1') }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn() }))
vi.mock('@/lib/shared/s3', () => ({
  putObjectBuffer: vi.fn(async (k: string) => k),
  presignObjectGet: vi.fn(async (k: string) => `https://signed/${k}`),
  presignStoredUrl: vi.fn(async (u: string) => `signed:${u}`),
  inspectObject: vi.fn(),
}))

import { query, queryOne, queryMany } from '@/lib/shared/db'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { putObjectBuffer, presignObjectGet, inspectObject } from '@/lib/shared/s3'
import { attachmentsFromInput, signAttachment, storeTeamUpload } from '@/lib/team-hub/uploads'
import { postMessage } from '@/lib/team-hub/messages'
import { requireReadable, resolveRecords, searchRecords } from '@/lib/team-hub/records'
import { shareRecord } from '@/lib/team-hub/share'
import { ADMIN_TEAM_SCOPE } from '@/lib/team-hub/scope'

const q1 = vi.mocked(queryOne)
const qm = vi.mocked(queryMany)

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const KEY = `team-hub/a1/${U1}.png`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
const none = { id: 'a1', role: 'manager', scopes: [] as string[] }
const orders = { id: 'a1', role: 'manager', scopes: ['orders:read'] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(putObjectBuffer).mockImplementation(async k => k)
  vi.mocked(presignObjectGet).mockImplementation(async k => `https://signed/${k}`)
})

describe('uploads', () => {
  it('rejects bytes that do not match the claimed type', async () => {
    await expect(storeTeamUpload('a1', new File(['definitely text'], 'a.png', { type: 'image/png' }))).rejects.toMatchObject({ status: 400, message: expect.stringContaining("doesn't look like") })
    await expect(storeTeamUpload('a1', new File([new Uint8Array([0, 1, 2])], 'a.txt', { type: 'text/plain' }))).rejects.toMatchObject({ status: 400 })
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })

  it('rejects a disallowed type, an empty file and an oversize image', async () => {
    await expect(storeTeamUpload('a1', new File(['x'], 'a.exe', { type: 'application/x-msdownload' }))).rejects.toMatchObject({ status: 400 })
    await expect(storeTeamUpload('a1', new File([], 'a.png', { type: 'image/png' }))).rejects.toMatchObject({ status: 400 })
    await expect(storeTeamUpload('a1', new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }))).rejects.toMatchObject({ status: 400 })
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })

  it('stores under the scope prefix with the type from the bytes and returns a signed link', async () => {
    const a = await storeTeamUpload('a1', new File([PNG], 'pic.png', { type: 'image/png' }))
    expect(a).toMatchObject({ name: 'pic.png', type: 'image/png', kind: 'image', size: PNG.length })
    expect(a.key).toMatch(/^team-hub\/a1\/[0-9a-f-]{36}\.png$/)
    expect(a.url).toBe(`https://signed/${a.key}`)
    expect(vi.mocked(putObjectBuffer).mock.calls[0][2]).toBe('image/png')
    const c = await storeTeamUpload('u9', new File([PNG], 'p.png', { type: 'image/png' }), { ...ADMIN_TEAM_SCOPE, uploadPrefix: 'controller-team-hub' })
    expect(c.key).toMatch(/^controller-team-hub\/u9\//)
  })

  it('signs a keyed attachment inline for images and as an attachment for documents', async () => {
    await signAttachment({ key: KEY, url: '', name: 'pic.png', type: 'image/png', size: 1, kind: 'image' })
    expect(vi.mocked(presignObjectGet).mock.calls[0][2]?.disposition).toMatch(/^inline; filename="pic.png"; filename\*=UTF-8''pic\.png$/)
    await signAttachment({ key: `team-hub/a1/${U1}.docx`, url: '', name: 'a b.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1, kind: 'file' })
    expect(vi.mocked(presignObjectGet).mock.calls[1][2]?.disposition).toMatch(/^attachment; filename="a b.docx"; filename\*=UTF-8''a%20b\.docx$/)
  })

  it('signs a legacy url only from the team-hub folder', async () => {
    const legacy = (url: string) => signAttachment({ key: '', url, name: 'a', type: 'image/png', size: 1, kind: 'image' })
    expect((await legacy('https://cdn.example.com/team-hub/a1/x.png')).url).toBe('signed:https://cdn.example.com/team-hub/a1/x.png')
    expect((await legacy('https://cdn.example.com/products/x.png')).url).toBe('')
  })

  it('accepts only the poster\'s own existing keys, with type and size from the bucket', async () => {
    await expect(attachmentsFromInput('a1', [{ key: `team-hub/other/${U1}.png`, name: 'x.png' }])).rejects.toMatchObject({ status: 400 })
    await expect(attachmentsFromInput('a1', [{ key: `controller-team-hub/a1/${U1}.png`, name: 'x.png' }])).rejects.toMatchObject({ status: 400 })
    await expect(attachmentsFromInput('a1', [{ key: `team-hub/a1/../${U1}.png`, name: 'x.png' }])).rejects.toMatchObject({ status: 400 })
    vi.mocked(inspectObject).mockResolvedValueOnce(null)
    await expect(attachmentsFromInput('a1', [{ key: KEY, name: 'x.png' }])).rejects.toMatchObject({ status: 400 })
    vi.mocked(inspectObject).mockResolvedValueOnce({ size: 5, contentType: 'audio/webm', head: Buffer.alloc(0) })
    await expect(attachmentsFromInput('a1', [{ key: KEY, name: 'x.png' }])).rejects.toMatchObject({ status: 400 })
    vi.mocked(inspectObject).mockResolvedValueOnce({ size: 4321, contentType: 'audio/webm', head: Buffer.alloc(0) })
    const [a] = await attachmentsFromInput('a1', [{ key: `team-hub/a1/${U1}.weba`, name: 'note', voice: true, duration: 7.5, width: -3 }])
    expect(a).toMatchObject({ size: 4321, type: 'audio/webm', kind: 'voice', duration: 7.5, width: null })
    await expect(attachmentsFromInput('a1', Array.from({ length: 11 }, () => ({ key: KEY, name: 'x' })))).rejects.toMatchObject({ status: 400 })
  })

  it('postMessage refuses a key outside the poster\'s prefix before writing anything', async () => {
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    await expect(postMessage('a1', 'c1', { body: 'hi', attachments: [{ key: `team-hub/someone-else/${U1}.png`, name: 'x.png' }] })).rejects.toMatchObject({ status: 400 })
    expect(q1).toHaveBeenCalledTimes(1)
    expect(vi.mocked(query)).not.toHaveBeenCalled()
  })
})

describe('records', () => {
  it('returns denied with no data, and runs no query, for a kind the viewer lacks', async () => {
    const cards = await resolveRecords(none, [{ kind: 'order', id: U1 }, { kind: 'quotation', id: U2 }])
    expect(cards).toEqual([{ kind: 'order', id: U1, access: 'denied' }, { kind: 'quotation', id: U2, access: 'denied' }])
    expect(qm).not.toHaveBeenCalled()
  })

  it('batches one query per kind in the order asked, marking absent rows missing', async () => {
    qm.mockResolvedValueOnce([{ id: U1, order_number: '1042', customer_name: 'Asha', total_amount: '1500.50', status: 'paid', created_at: new Date('2026-12-01T00:00:00Z') }] as any)
    const viewer = { ...orders, scopes: ['orders:read', 'products:read'] }
    const cards = await resolveRecords(viewer, [{ kind: 'order', id: U1 }, { kind: 'order', id: U2 }, { kind: 'invoice', id: U2 }])
    expect(qm).toHaveBeenCalledTimes(1)
    expect(qm.mock.calls[0][0]).toContain('= ANY($1::uuid[])')
    expect(qm.mock.calls[0][1]).toEqual([[U1, U2]])
    expect(cards[0]).toMatchObject({ access: 'ok', title: 'Order #1042', subtitle: 'Asha', amount: 1500.5, href: `/admin/orders/${U1}/view` })
    expect(cards[1]).toEqual({ kind: 'order', id: U2, access: 'missing' })
    expect(cards[2]).toEqual({ kind: 'invoice', id: U2, access: 'denied' })
  })

  it('treats a non-uuid id as missing without querying', async () => {
    expect(await resolveRecords(orders, [{ kind: 'order', id: 'nope' }])).toEqual([{ kind: 'order', id: 'nope', access: 'missing' }])
    expect(qm).not.toHaveBeenCalled()
  })

  it('requireReadable 403s without scope and 404s for a gone record', async () => {
    await expect(requireReadable(none, [{ kind: 'order', id: U1 }])).rejects.toMatchObject({ status: 403 })
    await expect(requireReadable(undefined, [{ kind: 'order', id: U1 }])).rejects.toMatchObject({ status: 403 })
    qm.mockResolvedValueOnce([])
    await expect(requireReadable(orders, [{ kind: 'order', id: U1 }])).rejects.toMatchObject({ status: 404 })
  })

  it('searches only the kinds the viewer can read and narrows by a kind word', async () => {
    expect(await searchRecords(none, 'order 1042', undefined)).toEqual([])
    expect(qm).not.toHaveBeenCalled()
    qm.mockResolvedValueOnce([{ id: U1, order_number: '1042', customer_name: 'Asha' }] as any)
    const hits = await searchRecords(orders, 'order 1042', undefined)
    expect(hits).toEqual([{ kind: 'order', id: U1, title: 'Order #1042', subtitle: 'Asha' }])
    expect(qm.mock.calls[0][1]).toEqual(['%1042%'])
  })

  it('postMessage rejects a record the poster can not read (403) and stores nothing', async () => {
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    await expect(postMessage('a1', 'c1', { body: '', records: [{ kind: 'order', id: U1 }], viewer: none })).rejects.toMatchObject({ status: 403 })
    expect(vi.mocked(query)).not.toHaveBeenCalled()
  })
})

describe('share', () => {
  const record = { kind: 'order' as const, id: U1 }

  it('needs read access to the record and exactly one target', async () => {
    await expect(shareRecord('a1', none, { record, channelId: 'c1' })).rejects.toMatchObject({ status: 403 })
    await expect(shareRecord('a1', orders, { record })).rejects.toMatchObject({ status: 400 })
    await expect(shareRecord('a1', orders, { record, channelId: 'c1', adminId: 'a2' })).rejects.toMatchObject({ status: 400 })
    expect(q1).not.toHaveBeenCalled()
  })

  it('posts the record reference only and notifies every other member without record data', async () => {
    qm.mockResolvedValueOnce([{ id: U1, order_number: '1042', customer_name: 'Asha Rao', total_amount: '99', status: 'paid', created_at: 't' }] as any)
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    qm.mockResolvedValueOnce([{ admin_id: 'a1', name: 'Me', email: '' }, { admin_id: 'a2', name: 'Dev', email: '' }, { admin_id: 'a3', name: 'Sam', email: '' }] as any)
    q1.mockResolvedValueOnce({ id: 'm1' } as any).mockResolvedValueOnce({ id: 'm1', channel_id: 'c1', created_at: 't', records: [record] } as any)
    const r = await shareRecord('a1', orders, { record, channelId: 'c1', note: 'please check' })
    expect(r.channelId).toBe('c1')
    const insert = q1.mock.calls.find(c => String(c[0]).includes('INSERT INTO team_messages'))!
    expect(insert[1]).toContain(JSON.stringify([record]))
    const notes = vi.mocked(createAdminNotification).mock.calls.map(c => c[0] as any)
    expect(notes.map(n => n.recipientAdminId).sort()).toEqual(['a2', 'a3'])
    expect(notes[0]).toMatchObject({ type: 'team_share', title: 'Me shared an order with you', message: 'please check' })
    expect(JSON.stringify(notes)).not.toContain('Asha Rao')
  })

  it('a record posted in a DM notifies the other member as a share, not a first DM', async () => {
    qm.mockResolvedValueOnce([{ id: U1, order_number: '1', created_at: 't' }] as any)
    q1.mockResolvedValueOnce({ role: 'member', kind: 'dm' } as any)
    qm.mockResolvedValueOnce([{ admin_id: 'a1', name: 'Me', email: '' }, { admin_id: 'a2', name: 'Dev', email: '' }] as any)
    q1.mockResolvedValueOnce({ id: 'm1' } as any).mockResolvedValueOnce({ id: 'm1', channel_id: 'c1', created_at: 't' } as any)
    await postMessage('a1', 'c1', { body: '', records: [record], viewer: orders })
    const types = vi.mocked(createAdminNotification).mock.calls.map(c => (c[0] as any).type)
    expect(types).toEqual(['team_share'])
    expect(vi.mocked(createAdminNotification).mock.calls[0][0]).toMatchObject({ message: 'Open Team hub to see it' })
  })
})
