import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({
  list: vi.fn(), detail: vi.fn(), end: vi.fn(), release: vi.fn(), edit: vi.fn(), erase: vi.fn(), due: vi.fn(), view: vi.fn(), save: vi.fn(), flows: vi.fn(), write: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: async (fn: () => unknown) => void (await fn()) }))
vi.mock('@controller/lib/outreach/mail/list', () => ({ listMails: m.list, mailDetail: m.detail }))
vi.mock('@controller/lib/outreach/mail/send', () => ({ sendDue: m.due }))
vi.mock('@controller/lib/outreach/mail/erase', () => ({ eraseThread: m.erase }))
vi.mock('@controller/lib/outreach/mail/threads', async orig => ({ ...(await orig<object>()), endThreads: m.end, releaseThreads: m.release, editDraft: m.edit }))
vi.mock('@controller/lib/outreach/mail/settings', async orig => ({ ...(await orig<object>()), mailSettingsView: m.view, saveMailSettings: m.save }))
vi.mock('@controller/lib/outreach/mail/write', () => ({ mailWorkflows: m.flows, writeToShops: m.write }))

import * as mails from '@controller/app/api/(admin)/admin/ecom/outreach/mails/route'
import * as one from '@controller/app/api/(admin)/admin/ecom/outreach/mails/[id]/route'
import * as settings from '@controller/app/api/(admin)/admin/ecom/outreach/mails/settings/route'
import * as workflows from '@controller/app/api/(admin)/admin/ecom/outreach/mails/workflows/route'
import { MailSettingsError } from '@controller/lib/outreach/mail/settings'
import { MailsError } from '@controller/lib/outreach/mail/threads'
import { ExecutionInputError } from '@controller/lib/outreach/workflows/executions'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const url = 'http://localhost/api/admin/ecom/outreach/mails'
const ID = '11111111-2222-4333-8444-555555555555'
const req = (method: string, body?: unknown, query = '') =>
  new NextRequest(url + query, { method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
const at = (id: string) => ({ params: Promise.resolve({ id }) })
const words = { mails: [{ step: 0, subject: ' A store ', body: 'Hello' }, { step: 1, subject: 'A store', body: 'Again' }] }
const start = { workflowId: ID, shopIds: [ID] }

const READS: [string, () => Promise<Response>][] = [
  ['the list', () => mails.GET(req('GET'))], ['one', () => one.GET(req('GET'), at(ID))], ['the settings', () => settings.GET(req('GET'))], ['the workflows', () => workflows.GET(req('GET'))],
]
const CHANGES: [string, () => Promise<Response>][] = [
  ['release', () => mails.POST(req('POST', { action: 'release', ids: [ID] }))], ['stop', () => mails.POST(req('POST', { action: 'stop', ids: [ID] }))], ['edit', () => one.PATCH(req('PATCH', words), at(ID))],
  ['delete', () => one.DELETE(req('DELETE'), at(ID))], ['the settings', () => settings.PATCH(req('PATCH', { mode: 'test' }))], ['write', () => workflows.POST(req('POST', start))],
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 25 })
  m.detail.mockResolvedValue({ id: ID, name: 'Mala Silks' })
  m.release.mockResolvedValue(1)
  m.end.mockResolvedValue(1)
  m.erase.mockResolvedValue(true)
  m.view.mockResolvedValue({ mode: 'draft', needs: ['mailbox'] })
  m.save.mockResolvedValue({ mode: 'test', needs: ['mailbox'] })
  m.flows.mockResolvedValue([{ id: ID, name: 'Store preview by email' }])
  m.write.mockResolvedValue({ started: 1, left: 0 })
})

describe('/api/admin/ecom/outreach/mails: who may', () => {
  it.each(READS)('reads %s with outreach read', async (_what, call) => {
    expect((await call()).status).toBe(200)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it.each(CHANGES)('changes with outreach write only: %s', async (_what, call) => {
    expect((await call()).status).toBeLessThan(300)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it.each([...READS, ...CHANGES])('does nothing for anyone else: %s', async (_what, call) => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await call()).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'viewer', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await call()).status).toBe(403)
    for (const f of Object.values(m)) expect(f).not.toHaveBeenCalled()
  })
})

describe('/mails', () => {
  it('passes the filters on, several values of one too', async () => {
    await mails.GET(req('GET', undefined, '?state=draft%7Csent&country=US%7CAU&test=true&q=silk&page=2'))
    expect(m.list).toHaveBeenCalledWith({ state: ['draft', 'sent'], country: ['US', 'AU'], test: true, q: 'silk', page: 2 })
    await mails.GET(req('GET'))
    expect(m.list).toHaveBeenLastCalledWith({ test: false })
  })

  it.each(['?state=open', '?country=DE', '?test=1', '?page=0', '?pageSize=201'])('refuses %s', async query => {
    expect((await mails.GET(req('GET', undefined, query))).status).toBe(400)
    expect(m.list).not.toHaveBeenCalled()
  })

  it('releases drafts and sends what is due after the answer; stopping sends nothing', async () => {
    expect(await (await mails.POST(req('POST', { action: 'release', ids: [ID] }))).json()).toEqual({ changed: 1 })
    expect(m.release).toHaveBeenCalledWith([ID], 'admin:a1')
    expect(m.due).toHaveBeenCalledTimes(1)
    expect(await (await mails.POST(req('POST', { action: 'stop', ids: [ID] }))).json()).toEqual({ changed: 1 })
    expect(m.end).toHaveBeenCalledWith({ ids: [ID] }, 'stopped', 'staff')
    expect(m.due).toHaveBeenCalledTimes(1)
  })

  it('says by its code why nothing goes out', async () => {
    m.release.mockRejectedValueOnce(new MailsError('off')).mockRejectedValueOnce(new Error('db down'))
    const answers = [await mails.POST(req('POST', { action: 'release', ids: [ID] })), await mails.POST(req('POST', { action: 'release', ids: [ID] }))]
    expect(answers.map(r => r.status)).toEqual([409, 500])
    expect((await answers[0].json()).code).toBe('off')
    expect(m.due).not.toHaveBeenCalled()
  })

  it.each([[{ action: 'send', ids: [ID] }], [{ action: 'release', ids: [] }], [{ action: 'release', ids: ['1'] }], [{ action: 'stop', ids: Array(201).fill(ID) }], [null]])('refuses %j', async body => {
    expect((await mails.POST(req('POST', body))).status).toBe(400)
    expect(m.release).not.toHaveBeenCalled()
    expect(m.end).not.toHaveBeenCalled()
  })
})

describe('/mails/[id]', () => {
  it('keeps new words of a draft, trimmed, and answers them', async () => {
    expect(await (await one.PATCH(req('PATCH', words), at(ID))).json()).toEqual({ id: ID, name: 'Mala Silks' })
    expect(m.edit).toHaveBeenCalledWith(ID, [{ step: 0, subject: 'A store', body: 'Hello' }, { step: 1, subject: 'A store', body: 'Again' }], 'admin:a1')
    m.edit.mockRejectedValueOnce(new MailsError('not_draft'))
    const late = await one.PATCH(req('PATCH', words), at(ID))
    expect([late.status, (await late.json()).code]).toEqual([409, 'not_draft'])
  })

  it.each([[{ mails: [] }], [{ mails: [{ step: 3, subject: 'x', body: 'x' }] }], [{ mails: [{ step: 0, subject: ' ', body: 'x' }] }], [{ mails: [{ step: 0, subject: 'x', body: 'x'.repeat(5001) }] }], [null]])('refuses %j', async body => {
    expect((await one.PATCH(req('PATCH', body), at(ID))).status).toBe(400)
    expect(m.edit).not.toHaveBeenCalled()
  })

  it('knows neither a wrong id nor one that is gone', async () => {
    for (const call of [() => one.GET(req('GET'), at('1')), () => one.PATCH(req('PATCH', words), at('1')), () => one.DELETE(req('DELETE'), at('1'))]) expect((await call()).status).toBe(404)
    m.detail.mockResolvedValue(null)
    m.erase.mockResolvedValue(false)
    expect([(await one.GET(req('GET'), at(ID))).status, (await one.DELETE(req('DELETE'), at(ID))).status]).toEqual([404, 404])
    expect(m.erase).toHaveBeenCalledWith(ID, 'admin:a1')
  })
})

describe('/mails/settings', () => {
  it('saves what was changed, and sends what is due only when sending is on', async () => {
    await settings.PATCH(req('PATCH', { mode: 'test', testAddresses: [' me@test.example '], dailyLimit: 5, gapMinutes: 10 }))
    expect(m.save).toHaveBeenCalledWith({ mode: 'test', testAddresses: ['me@test.example'], dailyLimit: 5, gapMinutes: 10 }, { id: 'a1', label: 'admin:a1' })
    expect(m.due).toHaveBeenCalledTimes(1)
    m.save.mockResolvedValue({ mode: 'draft' })
    await settings.PATCH(req('PATCH', { mode: 'draft' }))
    expect(m.due).toHaveBeenCalledTimes(1)
  })

  it('says what live sending still needs', async () => {
    m.save.mockRejectedValueOnce(new MailSettingsError('not_ready', ['mailbox', 'postalAddress']))
    const res = await settings.PATCH(req('PATCH', { mode: 'live' }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'not_ready', needs: ['mailbox', 'postalAddress'] })
    expect(m.due).not.toHaveBeenCalled()
  })

  it.each([[{ mode: 'on' }], [{ dailyLimit: 101 }], [{ dailyLimit: 2.5 }], [{ gapMinutes: 0 }], [{ testAddresses: Array(11).fill('me@test.example') }], [{ goOn: false }], [null]])('refuses %j', async body => {
    expect((await settings.PATCH(req('PATCH', body))).status).toBe(400)
    expect(m.save).not.toHaveBeenCalled()
  })
})

describe('/mails/workflows', () => {
  it('names the workflows that write, and starts one for listed shops', async () => {
    expect(await (await workflows.GET(req('GET'))).json()).toEqual({ workflows: [{ id: ID, name: 'Store preview by email' }] })
    const res = await workflows.POST(req('POST', start))
    expect([res.status, await res.json()]).toEqual([201, { started: 1, left: 0 }])
    expect(m.write).toHaveBeenCalledWith(ID, [ID], { id: 'a1', label: 'admin:a1' })
  })

  it('says why it started none', async () => {
    m.write.mockRejectedValueOnce(new MailsError('nobody')).mockRejectedValueOnce(new ExecutionInputError('Row 1: email is missing')).mockRejectedValueOnce(new Error('db down'))
    const answers = [await workflows.POST(req('POST', start)), await workflows.POST(req('POST', start)), await workflows.POST(req('POST', start))]
    expect(answers.map(r => r.status)).toEqual([409, 400, 500])
    expect((await answers[0].json()).code).toBe('nobody')
  })

  it.each([[{ ...start, shopIds: [] }], [{ ...start, shopIds: Array(51).fill(ID) }], [{ ...start, workflowId: '1' }], [null]])('refuses %j', async body => {
    expect((await workflows.POST(req('POST', body))).status).toBe(400)
    expect(m.write).not.toHaveBeenCalled()
  })
})
