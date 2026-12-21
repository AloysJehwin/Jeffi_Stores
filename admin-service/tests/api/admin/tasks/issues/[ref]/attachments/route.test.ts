import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tasks/attachments', () => ({ listAttachments: vi.fn(), addAttachment: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/tasks/issues/[ref]/attachments/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addAttachment, listAttachments } from '@/lib/tasks/attachments'
import { TaskError } from '@/lib/tasks/errors'

const U = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const admin = { adminId: U, role: 'admin', scopes: ['tasks:read', 'tasks:write'] }
const deny = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))
const URL_ = 'http://localhost/api/admin/tasks/issues/OPS-1/attachments'
const ctx = { params: Promise.resolve({ ref: 'OPS-1' }) }
const get = () => new NextRequest(URL_)
function upload(fields: Record<string, string | File>) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return new NextRequest(URL_, { method: 'POST', body: form })
}
const file = () => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'spec.pdf', { type: 'application/pdf' })

describe('tasks/issues/[ref]/attachments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(admin as any)
  })

  it('gates read and write', async () => {
    deny(401)
    expect((await GET(get(), ctx)).status).toBe(401)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:read')
    deny(403)
    expect((await POST(upload({ file: file() }), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'tasks:write')
    expect(addAttachment).not.toHaveBeenCalled()
  })

  it('GET lists the files', async () => {
    vi.mocked(listAttachments).mockResolvedValue([{ id: U2, name: 'spec.pdf' }] as any)
    expect(await (await GET(get(), ctx)).json()).toEqual({ attachments: [{ id: U2, name: 'spec.pdf' }] })
  })

  it('POST 400s without a file or with a bad comment id', async () => {
    expect((await POST(upload({ note: 'x' }), ctx)).status).toBe(400)
    expect((await POST(upload({ file: file(), commentId: 'c1' }), ctx)).status).toBe(400)
    expect(addAttachment).not.toHaveBeenCalled()
  })

  it('POST stores the file', async () => {
    vi.mocked(addAttachment).mockResolvedValue({ id: U2, name: 'spec.pdf' } as any)
    const res = await POST(upload({ file: file(), commentId: U2 }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ attachment: { id: U2, name: 'spec.pdf' } })
    expect(addAttachment).toHaveBeenCalledWith(U, 'OPS-1', expect.any(File), U2)
  })

  it('POST relays a refused file type', async () => {
    vi.mocked(addAttachment).mockRejectedValueOnce(new TaskError(400, 'attachmentType'))
    expect((await POST(upload({ file: file() }), ctx)).status).toBe(400)
  })
})
