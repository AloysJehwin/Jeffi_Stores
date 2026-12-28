import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ auditSupport: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/audit', () => audit)
const store = vi.hoisted(() => ({
  addEvent: vi.fn<(...a: any[]) => any>(),
  fileKey: vi.fn<(...a: any[]) => any>(),
  getIncident: vi.fn<(...a: any[]) => any>(),
  incidentDetail: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)
const s3 = vi.hoisted(() => ({ putObjectBuffer: vi.fn<(...a: any[]) => any>(), presignObjectGet: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/s3', () => s3)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/incidents/[id]/files/route'
import { MEDIA_MAX_BYTES } from '@controller/lib/owner-support/incidents/types'
import { detail, IID, incident } from '../../../../../../../components/support/incidents/incident-fixtures'

const EV = '55555555-5555-4555-8555-555555555555'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const url = 'http://localhost/api/admin/ecom/support/incidents/x/files'
const ctx = (id = IID) => ({ params: Promise.resolve({ id }) })
const upload = (file: File | null, caption?: string, id = IID) => {
  const fd = new FormData()
  if (file) fd.set('file', file)
  if (caption !== undefined) fd.set('caption', caption)
  return POST(new NextRequest(url, { method: 'POST', body: fd }), ctx(id))
}
const png = (size = 64, name = 'shot.png') => new File([new Uint8Array(size)], name, { type: 'image/png' })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.getIncident.mockResolvedValue(incident())
  store.incidentDetail.mockResolvedValue(detail())
  store.addEvent.mockResolvedValue({ id: 'e9' })
  s3.putObjectBuffer.mockImplementation(async (key: string) => key)
  s3.presignObjectGet.mockResolvedValue('https://files.example.test/signed?x=1')
})

describe('POST /support/incidents/[id]/files', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await upload(png())).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it('404s for an unknown incident and 400s without a file', async () => {
    expect((await upload(png(), undefined, 'nope')).status).toBe(404)
    store.getIncident.mockResolvedValue(null)
    expect((await upload(png())).status).toBe(404)
    store.getIncident.mockResolvedValue(incident())
    const res = await upload(null, 'only words')
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('noFileProvided')
  })

  it('refuses a type it does not take and a file over its kind limit', async () => {
    const svg = await upload(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }))
    expect(svg.status).toBe(415)
    expect((await svg.json()).error).toBe('incidents.unsupportedFile')
    expect((await upload(png(MEDIA_MAX_BYTES.image + 1))).status).toBe(413)
    expect(s3.putObjectBuffer).not.toHaveBeenCalled()
    expect(store.addEvent).not.toHaveBeenCalled()
  })

  it('stores a video on the timeline with its caption, and logs it', async () => {
    const res = await upload(new File([new Uint8Array(2048)], 'screen recording.mp4', { type: 'video/mp4' }), `  ${'c'.repeat(600)}  `)
    expect(res.status).toBe(201)
    const [id, e] = store.addEvent.mock.calls[0]
    expect(id).toBe(IID)
    expect(e).toMatchObject({ kind: 'file', body: 'c'.repeat(500), actor: { id: 'c-1', name: 'Test Member' } })
    expect(e.file).toEqual({ name: 'screen_recording.mp4', mime: 'video/mp4', size: 2048, key: expect.stringMatching(new RegExp(`^support-incidents/${IID}/[0-9a-f-]{36}-screen_recording\\.mp4$`)) })
    expect(audit.auditSupport.mock.calls[0][1]).toMatchObject({ action: 'upload', entityId: IID, metadata: { eventId: 'e9', mime: 'video/mp4', size: 2048 } })
  })
})

describe('GET /support/incidents/[id]/files', () => {
  const open = (qs: string, id = IID) => GET(new NextRequest(`${url}${qs}`), ctx(id))

  it('opens a timeline file through a short link, in place for pictures', async () => {
    store.fileKey.mockResolvedValue({ key: 'support-incidents/i/k-shot.png', name: 'shot.png', mime: 'image/png', size: 64 })
    const res = await open(`?event=${EV}`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://files.example.test/signed?x=1')
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.fileKey).toHaveBeenCalledWith(IID, EV)
    expect(s3.presignObjectGet).toHaveBeenCalledWith('support-incidents/i/k-shot.png', 900, { disposition: 'inline; filename="shot.png"' })
  })

  it('404s for a bad link or a file that is not there', async () => {
    expect((await open('?event=nope')).status).toBe(404)
    expect((await open(`?event=${EV}`, 'nope')).status).toBe(404)
    expect(store.fileKey).not.toHaveBeenCalled()
    store.fileKey.mockResolvedValue(null)
    expect((await open(`?event=${EV}`)).status).toBe(404)
    expect(s3.presignObjectGet).not.toHaveBeenCalled()
  })
})
