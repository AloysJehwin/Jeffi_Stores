// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The two addresses beside a preview's page: /take ("Make this my store") and /picture (its link card).

const h = vi.hoisted(() => ({ previewByToken: vi.fn(), previewPicture: vi.fn(), takePreview: vi.fn(), resolveOwnerSession: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (n === 'owner_sid' ? { value: 'sid' } : undefined) }) }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`to ${to}`)
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: h.resolveOwnerSession }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@controller/lib/store-preview/store', () => ({ previewByToken: h.previewByToken }))
vi.mock('@controller/lib/store-preview/picture', () => ({ previewPicture: h.previewPicture }))
vi.mock('@controller/lib/store-preview/take', () => ({ takePreview: h.takePreview }))

import { GET as picture } from '@controller/app/(store-preview)/ecom/store-preview/[token]/picture/route'
import { GET as take } from '@controller/app/(store-preview)/ecom/store-preview/[token]/take/route'

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA'
const BASE = `/store-preview/${TOKEN}`
const at = (path: string) => [new NextRequest(`https://ecom.example${BASE}${path}`), { params: Promise.resolve({ token: TOKEN }) }] as const

beforeEach(() => {
  vi.resetAllMocks()
  h.previewByToken.mockResolvedValue({ token: TOKEN, name: 'Made-up Books' })
  h.resolveOwnerSession.mockResolvedValue({ id: 'owner-1' })
  h.takePreview.mockResolvedValue(undefined)
})

describe('/take', () => {
  it('signed in: fills the sign-up and opens it', async () => {
    await expect(take(...at('/take'))).rejects.toThrow('to /onboard')
    expect(h.resolveOwnerSession).toHaveBeenCalledWith('sid', {})
    expect(h.takePreview).toHaveBeenCalledWith(expect.objectContaining({ name: 'Made-up Books' }), 'owner-1')
  })

  it('signed out: signs in first and comes back here', async () => {
    h.resolveOwnerSession.mockResolvedValue(null)
    await expect(take(...at('/take'))).rejects.toThrow(`to /signin?next=${encodeURIComponent(`${BASE}/take`)}`)
    expect(h.takePreview).not.toHaveBeenCalled()
  })

  it('goes to the page, which says so, when the preview is gone', async () => {
    h.previewByToken.mockResolvedValue(null)
    await expect(take(...at('/take'))).rejects.toThrow(`to ${BASE}`)
    expect(h.resolveOwnerSession).not.toHaveBeenCalled()
  })

  it('still opens the sign-up when it could not be filled', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.takePreview.mockRejectedValue(new Error('db down'))
    await expect(take(...at('/take'))).rejects.toThrow('to /onboard')
    log.mockRestore()
  })
})

describe('/picture', () => {
  it('gives the picture, and 404 when there is none', async () => {
    h.previewPicture.mockResolvedValue(new Response('png'))
    expect(await (await picture(...at('/picture'))).text()).toBe('png')
    h.previewPicture.mockResolvedValue(null)
    expect((await picture(...at('/picture'))).status).toBe(404)
    h.previewByToken.mockResolvedValue(null)
    expect((await picture(...at('/picture'))).status).toBe(404)
  })
})
