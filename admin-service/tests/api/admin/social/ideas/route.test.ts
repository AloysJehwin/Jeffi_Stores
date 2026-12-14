import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ readJson: vi.fn() }))
vi.mock('@/lib/social/ideas', () => ({ socialAbout: vi.fn(), suggestPostIdeas: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/social/ideas/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { socialAbout, suggestPostIdeas } from '@/lib/social/ideas'

const req = () => new NextRequest('http://localhost/api/admin/social/ideas', { method: 'POST' })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(socialAbout).mockResolvedValue('the store')
})

describe('POST /api/admin/social/ideas', () => {
  it('passes the 401 and 403 from the scope check through', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(401))
    expect((await POST(req())).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await POST(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:write')
    expect(suggestPostIdeas).not.toHaveBeenCalled()
  })

  it('returns the ideas for the trimmed subject and brief', async () => {
    vi.mocked(readJson).mockResolvedValue({ subject: ' Pro plan ', brief: ' festive ', count: 2 })
    vi.mocked(suggestPostIdeas).mockResolvedValue([{ caption: 'c', hashtags: [] }] as any)
    expect(await (await POST(req())).json()).toEqual({ ideas: [{ caption: 'c', hashtags: [] }] })
    expect(suggestPostIdeas).toHaveBeenCalledWith({ about: 'the store', subject: 'Pro plan', brief: 'festive', count: 2 })
  })

  it('writes about ecom for a controller member and defaults the count to 3', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', controller: true } as any)
    vi.mocked(readJson).mockResolvedValue(null)
    vi.mocked(suggestPostIdeas).mockResolvedValue([])
    await POST(req())
    expect(socialAbout).toHaveBeenCalledWith(true)
    expect(suggestPostIdeas).toHaveBeenCalledWith(expect.objectContaining({ subject: '', brief: '', count: 3 }))
  })

  it('maps a failure to 502 and a plan refusal to 403', async () => {
    vi.mocked(readJson).mockResolvedValue({})
    vi.mocked(suggestPostIdeas).mockRejectedValueOnce(new Error('ai down'))
    const bad = await POST(req())
    expect(bad.status).toBe(502)
    expect((await bad.json()).error).toBe('ai down')
    vi.mocked(suggestPostIdeas).mockRejectedValueOnce(Object.assign(new Error('plan'), { status: 403 }))
    expect((await POST(req())).status).toBe(403)
  })
})
