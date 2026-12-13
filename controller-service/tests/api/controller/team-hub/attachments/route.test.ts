import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/shared/s3', () => ({ putObjectBuffer: vi.fn(), getS3Url: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/team-hub/attachments/route'
import { requireController } from '@/lib/controller-auth/gate'
import { putObjectBuffer, getS3Url } from '@/lib/shared/s3'

const upload = (file?: File) => {
  const form = new FormData()
  if (file) form.append('file', file)
  return new NextRequest('http://localhost/api/controller/team-hub/attachments', { method: 'POST', body: form })
}

describe('POST /api/controller/team-hub/attachments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1' } as any)
    vi.mocked(putObjectBuffer).mockImplementation(async k => k)
    vi.mocked(getS3Url).mockImplementation(async k => `https://cdn/${k}`)
  })

  it('is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(upload(new File(['x'], 'a.png', { type: 'image/png' })))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })

  it('stores an allowed file under the caller\'s folder', async () => {
    const res = await POST(upload(new File(['hello'], 'notes.pdf', { type: 'application/pdf' })))
    expect(res.status).toBe(201)
    const { attachment } = await res.json()
    expect(attachment).toMatchObject({ name: 'notes.pdf', type: 'application/pdf', size: 5 })
    expect(vi.mocked(putObjectBuffer).mock.calls[0][0]).toMatch(/^controller-team-hub\/a1\/[0-9a-f-]+\.pdf$/)
  })

  it('400s on a type outside the list, a missing file, and a file over 10 MB', async () => {
    expect((await POST(upload(new File(['x'], 'a.exe', { type: 'application/x-msdownload' })))).status).toBe(400)
    expect((await POST(upload())).status).toBe(400)
    expect((await POST(upload(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })))).status).toBe(400)
    expect(putObjectBuffer).not.toHaveBeenCalled()
  })
})
