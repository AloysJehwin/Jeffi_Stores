// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// The page the look check's camera opens: only with a valid token for that site, only the custom design as saved.

const m = vi.hoisted(() => ({ tokenOk: vi.fn(), site: null as unknown, preview: null as unknown, getShowcaseById: vi.fn(), drawShowcase: vi.fn() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: m.getShowcaseById }))
vi.mock('@controller/lib/showcase-custom/look', () => ({ previewTokenOk: m.tokenOk }))
vi.mock('@controller/lib/showcase-custom/preview', () => ({ customPreview: async () => m.preview }))
vi.mock('@controller/lib/showcase-custom/drawn', () => ({ drawShowcase: m.drawShowcase }))

import Page from '@controller/app/(studio)/ecom/look/[siteId]/page'

const SITE_ID = '11111111-1111-4111-8111-111111111111'
const open = async (siteId = SITE_ID, t: string | string[] = 'token') => renderToStaticMarkup(await Page({ params: Promise.resolve({ siteId }), searchParams: Promise.resolve({ t }) }))
const NEW = { kind: 'new', page: { order: [] }, theme: { primary: '#111111' }, business: { name: 'Stitch & Co' }, content: { words: {} } }

beforeEach(() => {
  vi.clearAllMocks()
  m.tokenOk.mockImplementation((t: unknown) => t === 'token')
  m.getShowcaseById.mockResolvedValue({ id: SITE_ID, theme: { primary: '#222222' } })
  m.preview = NEW
  m.drawShowcase.mockImplementation(async () => <p>drawn</p>)
})

describe('the look page', () => {
  it('draws the saved design, without a banner, for a valid token', async () => {
    expect(await open()).toBe('<p>drawn</p>')
    expect(m.tokenOk).toHaveBeenCalledWith('token', SITE_ID)
    expect(m.drawShowcase).toHaveBeenCalledWith({ page: NEW.page, theme: NEW.theme, revised: { business: NEW.business, content: NEW.content }, banner: null }, { primary: '#222222' })
  })

  it('is not there without a valid token, for another address or for anything but the design', async () => {
    await expect(open(SITE_ID, 'forged')).rejects.toThrow('NEXT_NOT_FOUND')
    expect(m.getShowcaseById).not.toHaveBeenCalled()
    await expect(open('not-a-site')).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(open(SITE_ID, ['a', 'b'])).rejects.toThrow('NEXT_NOT_FOUND')
    expect(m.tokenOk).toHaveBeenLastCalledWith(undefined, SITE_ID)
    m.preview = { ...NEW, kind: 'opening' }
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND')
    m.preview = null
    await expect(open()).rejects.toThrow('NEXT_NOT_FOUND')
  })
})
