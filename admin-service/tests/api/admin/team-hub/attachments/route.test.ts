import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/s3', () => ({ putObjectBuffer: vi.fn(), presignObjectGet: vi.fn(), presignStoredUrl: vi.fn(), inspectObject: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/attachments/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { putObjectBuffer, presignObjectGet } from '@/lib/shared/s3'

const upload = (file?: File) => {
  const form = new FormData()
  if (file) form.append('file', file)
  return new NextRequest('http://localhost/api/admin/team-hub/attachments', { method: 'POST', body: form })
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

describe('POST /api/admin/team-hub/attachments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(putObjectBuffer).mockImplementation(async k => k)
    vi.mocked(presignObjectGet).mockImplementation(async k => `https://signed/${k}`)
  })

  it('is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(upload(new File([PNG], 'a.png', { type: 'image/png' })))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })

  it('stores an allowed file under the caller\'s folder and returns a signed link', async () => {
    const res = await POST(upload(new File([PNG], 'pic.png', { type: 'image/png' })))
    expect(res.status).toBe(201)
    const { attachment } = await res.json()
    expect(attachment).toMatchObject({ name: 'pic.png', type: 'image/png', size: PNG.length, kind: 'image' })
    expect(attachment.key).toMatch(/^team-hub\/a1\/[0-9a-f-]+\.png$/)
    expect(attachment.url).toBe(`https://signed/${attachment.key}`)
    expect(vi.mocked(putObjectBuffer).mock.calls[0][0]).toBe(attachment.key)
  })

  it('takes an empty type from the file extension and strips codec parameters', async () => {
    const pdf = await POST(upload(new File(['%PDF-1.4 x'], 'doc.pdf', { type: '' })))
    expect((await pdf.json()).attachment).toMatchObject({ type: 'application/pdf', kind: 'file' })
    const voice = await POST(upload(new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0])], 'v.webm', { type: 'audio/webm;codecs=opus' })))
    expect((await voice.json()).attachment).toMatchObject({ type: 'audio/webm', kind: 'audio' })
  })

  it('400s on a type outside the list, a missing file, bytes that do not match the type, and an oversize image', async () => {
    expect((await POST(upload(new File(['x'], 'a.exe', { type: 'application/x-msdownload' })))).status).toBe(400)
    expect((await POST(upload())).status).toBe(400)
    const fake = await POST(upload(new File(['not a png at all'], 'a.png', { type: 'image/png' })))
    expect(fake.status).toBe(400)
    expect((await fake.json()).error).toMatch(/doesn't look like/)
    expect((await POST(upload(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })))).status).toBe(400)
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })
})
