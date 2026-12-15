import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/google-ads/keywords', () => ({ generateKeywordIdeas: vi.fn(async () => [{ text: 'online store builder' }]) }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({ ecomAdsClient: vi.fn(async () => ({ ads: { customerId: '1' }, writeMode: 'validate' })) }))

import { POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/keyword-ideas/route'
import { requireController } from '@/lib/controller-auth/gate'
import { generateKeywordIdeas } from '@/lib/google-ads/keywords'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/google-ads/keyword-ideas', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1' } as any)
})

describe('marketing/google-ads/keyword-ideas', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ seeds: ['x'] })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
  })

  it('needs a seed or a page link', async () => {
    expect((await post({ seeds: [] })).status).toBe(400)
    expect(generateKeywordIdeas).not.toHaveBeenCalled()
  })

  it('asks Keyword Planner on ecom’s account', async () => {
    const body = await (await post({ seeds: ['store builder'], url: 'https://ecom.example/' })).json()
    expect(body.ideas).toEqual([{ text: 'online store builder' }])
    expect(generateKeywordIdeas).toHaveBeenCalledWith({ customerId: '1' }, expect.objectContaining({ seeds: ['store builder'], url: 'https://ecom.example/', pageSize: 50 }))
  })
})
