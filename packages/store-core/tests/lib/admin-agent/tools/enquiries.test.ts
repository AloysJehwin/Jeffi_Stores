import { describe, it, expect, vi, beforeEach } from 'vitest'

const shared = vi.hoisted(() => ({ callInternalApi: vi.fn() }))
vi.mock('@/lib/admin-agent/actions/shared', () => shared)
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), queryCount: vi.fn(), pool: {} }))
const lib = vi.hoisted(() => ({ enquiryPeople: vi.fn(), enquiryDetail: vi.fn(), listEnquiries: vi.fn() }))
vi.mock('@/lib/enquiries/change', () => ({ enquiryPeople: lib.enquiryPeople }))
vi.mock('@/lib/enquiries/detail', () => ({ enquiryDetail: lib.enquiryDetail }))
vi.mock('@/lib/enquiries/list', () => ({ listEnquiries: lib.listEnquiries }))

import { updateEnquiry } from '@/lib/admin-agent/actions/enquiries'
import { ACTION_SCOPES, describeActorCapabilities, TOOL_SCOPES } from '@/lib/admin-agent/permissions'
import { cleanPageContext, pageContextNote, pageTools } from '@/lib/admin-agent/page-context'
import { toolFor } from '@/lib/admin-agent/region'
import { ENQUIRY_TOOLS } from '@/lib/admin-agent/tools/enquiries'
import { countryLocale } from '@/lib/ai/prompt-locale'

const ID = '11111111-1111-4111-8111-111111111111'
const actor = { adminId: 'me-id', role: 'staff', scopes: ['enquiries:read', 'enquiries:write'] }
const tool = (name: string) => ENQUIRY_TOOLS.find(t => t.name === name)!
const list = (input: Record<string, unknown>) => tool('list_enquiries').handler(input, actor) as Promise<any>
const propose = (input: Record<string, unknown>) => tool('propose_update_enquiry').handler({ enquiryId: ID, ...input }, actor) as Promise<any>
const row = {
  id: ID, source: 'indiamart', kind: 'message', received_at: '2026-12-26T05:00:00Z', status: 'new', waiting: false, buyer_name: 'Ravi', buyer_company: 'Acme Tools', buyer_phone: '9000000001',
  buyer_city: 'Pune', buyer_state: 'Maharashtra', do_not_call: false, product: 'Hex bolt', quantity: '100 pcs', assigned: null, quotation_id: null,
}
const enquiry = {
  ...row, buyer_email: 'ravi@acme.test', product_name: 'Hex bolt', category_name: null, subject: null, message: `Price please ${'x'.repeat(3000)}`, assigned_to: null, assigned_name: null, replied_at: null, note: null,
  raw: { SENDER_MOBILE: '9000000001' }, product: null, customer: null, quotation: null, order: null, others: [], orders: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  lib.enquiryPeople.mockResolvedValue([{ id: 'me-id', name: 'Asha Rao' }, { id: 'a2', name: 'Dev Kumar' }])
  lib.enquiryDetail.mockResolvedValue(enquiry)
  lib.listEnquiries.mockResolvedValue({ rows: [row], total: 1 })
})

describe('the assistant and enquiries', () => {
  it('reads with enquiries:read, changes with enquiries:write, and has neither abroad', () => {
    expect([TOOL_SCOPES.list_enquiries, TOOL_SCOPES.propose_update_enquiry, ACTION_SCOPES.update_enquiry]).toEqual(['enquiries:read', 'enquiries:write', 'enquiries:write'])
    for (const t of ENQUIRY_TOOLS) expect(toolFor(t, countryLocale('DE')), t.name).toBeNull()
    expect(describeActorCapabilities(actor, countryLocale('IN'))).toMatch(/Can change: Enquiries\./)
    expect(describeActorCapabilities(actor, countryLocale('DE'))).not.toContain('Enquiries')
  })

  it('lists with the page\'s own filters, "me" and "nobody" included, without phone or mail', async () => {
    const r = await list({ source: 'IndiaMART', status: 'new', waiting: true, assignedTo: 'me', from: '2026-12-01', limit: 500 })
    expect(lib.listEnquiries).toHaveBeenCalledWith({ source: 'indiamart', status: 'new', waiting: 'true', assigned: 'Asha Rao', from: '2026-12-01' }, 1, 50)
    expect(r).toMatchObject({ ok: true, count: 1, summary: '1 enquiry matches.', data: { enquiries: [{ id: ID, source: 'IndiaMART', buyer: 'Acme Tools', place: 'Pune, Maharashtra', product: 'Hex bolt' }] } })
    expect(JSON.stringify(r)).not.toMatch(/9000000001|acme\.test/)
    await list({ assignedTo: 'nobody' })
    expect(lib.listEnquiries).toHaveBeenLastCalledWith({ whose: 'nobody' }, 1, 20)
    await expect(list({ status: 'open' })).rejects.toThrow('status must be one of: new')
  })

  it('reads one enquiry with its message, without phone, mail or the raw answer of the source', async () => {
    const { data } = await list({ enquiryId: ID })
    expect(lib.enquiryDetail).toHaveBeenCalledWith(ID, actor)
    expect(data.enquiry).toMatchObject({ company: 'Acme Tools', status: 'new', quantity: '100 pcs' })
    expect(data.enquiry.message).toHaveLength(2001)
    expect(JSON.stringify(data)).not.toMatch(/9000000001|acme\.test/)
    await expect(list({ enquiryId: 'x' })).rejects.toThrow('Enquiry not found')
  })

  it('proposes who works on it and the status, and nothing when it is so already', async () => {
    const p = await propose({ assignTo: 'Dev', status: 'in_work' })
    expect(p).toMatchObject({ proposed: true, kind: 'update_enquiry', payload: { enquiryId: ID, patch: { assignedTo: 'a2', status: 'in_work' } } })
    expect(p.confirmation).toBe('IndiaMART enquiry of Acme Tools: give it to Dev Kumar and set it to "In work"?')
    expect(await propose({ assignTo: 'nobody', status: 'new' })).toMatchObject({ proposed: false })
    await expect(propose({ assignTo: 'Zed' })).rejects.toThrow(/Zed|zed/)
  })

  it("makes the approved change through the page's own route", async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: true, status: 200, data: { enquiry } })
    const act = (payload: unknown) => ({ id: 'a1', admin_id: 'me-id', conversation_id: 'c1', kind: 'update_enquiry', payload, status: 'approved' }) as any
    const r = await updateEnquiry(act({ enquiryId: ID, patch: { assignedTo: 'a2', note: 'smuggled' } }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'PATCH', `/api/admin/enquiries/${ID}`, { status: undefined, assignedTo: 'a2' })
    expect(r).toMatchObject({ error: null, result: { href: `/admin/enquiries/${ID}/view` } })
    shared.callInternalApi.mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'Choose somebody' } })
    expect((await updateEnquiry(act({ enquiryId: ID, patch: { assignedTo: 'gone' } }), 'cookie')).error).toBe('Choose somebody')
    expect((await updateEnquiry(act({ enquiryId: '../orders', patch: {} }), 'cookie')).error).toBe('Invalid change')
    expect(shared.callInternalApi).toHaveBeenCalledTimes(2)
  })

  it('knows the enquiry or the list on the page', () => {
    const pc = cleanPageContext({ path: `/admin/enquiries/${ID}/view`, entity: { kind: 'enquiry', id: ID } })
    expect(pageTools(pc)).toContain('propose_update_enquiry')
    expect(pageContextNote(pc)).toContain('To change it, use propose_update_enquiry')
    const onList = cleanPageContext({ path: '/admin/enquiries', query: 'source=justdial' })
    expect(pageTools(onList)).toEqual(expect.arrayContaining(['get_page_rows', 'list_enquiries']))
    expect(pageContextNote(onList)).toContain('Enquiries list')
  })
})
