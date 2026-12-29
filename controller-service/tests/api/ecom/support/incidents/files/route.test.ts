import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))
const owner = vi.hoisted(() => ({ ownerApi: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/ecom/owner-api', () => owner)
const inbound = vi.hoisted(() => ({ handleOwnerChat: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbound', () => inbound)
const mine = vi.hoisted(() => ({
  ownerFile: vi.fn<(...a: any[]) => any>(),
  ownerFileCount: vi.fn<(...a: any[]) => any>(),
  ownerIncidents: vi.fn<(...a: any[]) => any>(),
  ownerReported: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/incidents/owner-store', () => mine)
const store = vi.hoisted(() => ({ addEvent: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)
const s3 = vi.hoisted(() => ({ putObjectBuffer: vi.fn<(...a: any[]) => any>(), presignObjectGet: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/s3', () => s3)

import { GET, POST } from '@controller/app/api/(ecom)/ecom/support/incidents/files/route'
import { MAX_OWNER_FILES, MEDIA_MAX_BYTES } from '@controller/lib/owner-support/incidents/types'
import { IID, ownerIncident } from '../../../../../components/support/incidents/incident-fixtures'

const EV = '55555555-5555-4555-8555-555555555555'
const SESSION = { owner: { id: 'o1', email: 'owner@example.test', name: 'Test Owner' }, tenant: { id: 't1' }, tenants: [] }
const url = 'http://localhost/api/ecom/support/incidents/files'
const upload = (file: File | null, incident: string | null = IID) => {
  const fd = new FormData()
  if (file) fd.set('file', file)
  return POST(new NextRequest(`${url}${incident === null ? '' : `?incident=${incident}`}`, { method: 'POST', body: fd }))
}
const voice = (size = 512) => new File([new Uint8Array(size)], 'voice note.ogg', { type: 'audio/ogg; codecs=opus' })

beforeEach(() => {
  vi.clearAllMocks()
  owner.ownerApi.mockResolvedValue(SESSION)
  mine.ownerReported.mockResolvedValue({ number: 7, status: 'investigating' })
  mine.ownerFileCount.mockResolvedValue(0)
  mine.ownerIncidents.mockResolvedValue([ownerIncident()])
  s3.putObjectBuffer.mockImplementation(async (key: string) => key)
  s3.presignObjectGet.mockResolvedValue('https://files.example.test/signed?x=1')
})

describe('POST /api/ecom/support/incidents/files', () => {
  it('needs a signed-in owner', async () => {
    owner.ownerApi.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await upload(voice())).status).toBe(401)
    expect(mine.ownerReported).not.toHaveBeenCalled()
  })

  it('takes files only on their own report', async () => {
    expect((await upload(voice(), null)).status).toBe(404)
    expect((await upload(voice(), 'nope')).status).toBe(404)
    expect(mine.ownerReported).not.toHaveBeenCalled()
    mine.ownerReported.mockResolvedValue(null)
    expect((await upload(voice())).status).toBe(404)
    expect(mine.ownerReported).toHaveBeenCalledWith('o1', IID)
    expect(s3.putObjectBuffer).not.toHaveBeenCalled()
  })

  it('refuses a closed report, too many files, no file and the wrong kind', async () => {
    mine.ownerReported.mockResolvedValue({ number: 7, status: 'closed' })
    expect((await upload(voice())).status).toBe(409)
    mine.ownerReported.mockResolvedValue({ number: 7, status: 'fixed' })
    mine.ownerFileCount.mockResolvedValue(MAX_OWNER_FILES)
    const many = await upload(voice())
    expect(many.status).toBe(429)
    expect((await many.json()).error).toBe('incidents.tooManyFiles')
    mine.ownerFileCount.mockResolvedValue(MAX_OWNER_FILES - 1)
    expect((await upload(null)).status).toBe(400)
    expect((await upload(new File(['<html>'], 'page.html', { type: 'text/html' }))).status).toBe(415)
    expect((await upload(voice(MEDIA_MAX_BYTES.audio + 1))).status).toBe(413)
    expect(s3.putObjectBuffer).not.toHaveBeenCalled()
    expect(store.addEvent).not.toHaveBeenCalled()
  })

  it('keeps the file in their folder, on the timeline, and names it in their Help chat', async () => {
    const res = await upload(voice())
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ incidents: [ownerIncident()] })
    const [id, e] = store.addEvent.mock.calls[0]
    expect(id).toBe(IID)
    expect(e).toMatchObject({ kind: 'owner_note', actor: { id: null, name: 'Test Owner' }, ownerId: 'o1' })
    expect(e.file).toEqual({ name: 'voice_note.ogg', mime: 'audio/ogg', size: 512, key: expect.stringMatching(new RegExp(`^support-incidents/${IID}/owner/[0-9a-f-]{36}-voice_note\\.ogg$`)) })
    expect(inbound.handleOwnerChat).toHaveBeenCalledWith({ id: 'o1', email: 'owner@example.test', name: 'Test Owner' }, 't1', '#7', [{ name: 'voice_note.ogg', mime: 'audio/ogg', size: 512 }])
  })

  it('names the file in the Help chat of the store the report was for', async () => {
    mine.ownerReported.mockResolvedValue({ number: 7, status: 'investigating', tenantId: 't2' })
    expect((await upload(voice())).status).toBe(201)
    expect(inbound.handleOwnerChat.mock.calls[0][1]).toBe('t2')
  })
})

describe('GET /api/ecom/support/incidents/files', () => {
  const open = (qs: string) => GET(new NextRequest(`${url}${qs}`))

  it('opens one of their own files through a short link', async () => {
    mine.ownerFile.mockResolvedValue({ key: 'support-incidents/i/owner/k-voice.ogg', name: 'voice.ogg', mime: 'audio/ogg', size: 512 })
    const res = await open(`?incident=${IID}&event=${EV}`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://files.example.test/signed?x=1')
    expect(mine.ownerFile).toHaveBeenCalledWith('o1', IID, EV)
    expect(s3.presignObjectGet).toHaveBeenCalledWith('support-incidents/i/owner/k-voice.ogg', 900, { disposition: 'inline; filename="voice.ogg"' })
  })

  it("404s for anyone else's file and for bad links", async () => {
    expect((await open(`?incident=${IID}&event=nope`)).status).toBe(404)
    expect((await open(`?event=${EV}`)).status).toBe(404)
    expect(mine.ownerFile).not.toHaveBeenCalled()
    mine.ownerFile.mockResolvedValue(null)
    expect((await open(`?incident=${IID}&event=${EV}`)).status).toBe(404)
    expect(s3.presignObjectGet).not.toHaveBeenCalled()
  })
})
