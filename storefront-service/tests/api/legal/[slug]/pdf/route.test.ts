import { vi, describe, it, expect, beforeEach } from 'vitest'

const shopperPolicyBySlug = vi.hoisted(() => vi.fn())
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperPolicyBySlug }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en', 'hi'] }) }))
vi.mock('@/lib/legals/store-policies', () => ({
  getStoreLegalContext: vi.fn(async () => ({ slug: null, info: null })),
  storeSealForPdf: vi.fn(async () => undefined),
  policyPdfName: (store: string | null, slug: string) => `${store || 'jeffistores'}-${slug}.pdf`,
}))
vi.mock('@/lib/documents/policy-pdf', () => ({
  generatePolicyPDF: vi.fn(),
}))

import { GET } from '@storefront/app/api/(public)/legal/[slug]/pdf/route'
import { getStoreLegalContext, storeSealForPdf } from '@/lib/legals/store-policies'
import { generatePolicyPDF } from '@/lib/documents/policy-pdf'

const mockGetPolicy = shopperPolicyBySlug
const mockGeneratePDF = vi.mocked(generatePolicyPDF)

const params = { params: Promise.resolve({ slug: 'privacy-policy' }) }

function makeRequest(query = '') {
  return new Request(`http://localhost/api/legal/privacy-policy/pdf${query}`)
}

const mockPolicy = {
  slug: 'privacy-policy',
  title: 'Privacy Policy',
  content: 'Content here',
}

describe('GET /api/legal/[slug]/pdf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 404 when policy not found', async () => {
    mockGetPolicy.mockResolvedValueOnce(undefined as any)
    const res = await GET(makeRequest() as any, params as any)
    expect(res.status).toBe(404)
  })

  it('returns PDF binary with correct headers on success', async () => {
    const pdfBuffer = Buffer.from('fake-pdf-data')
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockResolvedValueOnce(pdfBuffer as any)

    const res = await GET(makeRequest() as any, params as any)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toContain('privacy-policy')
    expect(res.headers.get('content-disposition')).toContain('.pdf')
    expect(res.headers.get('content-length')).toBe(String(pdfBuffer.length))
  })

  it('sets cache-control header', async () => {
    const pdfBuffer = Buffer.from('pdf')
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockResolvedValueOnce(pdfBuffer as any)

    const res = await GET(makeRequest() as any, params as any)
    expect(res.headers.get('cache-control')).toContain('max-age=3600')
  })

  it('caches publicly only when the URL names the language', async () => {
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any).mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockResolvedValueOnce(Buffer.from('pdf') as any).mockResolvedValueOnce(Buffer.from('pdf') as any)

    const named = await GET(makeRequest('?locale=hi') as any, params as any)
    expect(named.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(named.headers.get('vary')).toBeNull()

    const fromCookie = await GET(makeRequest() as any, params as any)
    expect(fromCookie.headers.get('cache-control')).toBe('private, max-age=3600')
    expect(fromCookie.headers.get('vary')).toBe('Accept-Language, Cookie')
  })

  it('returns 500 when generatePolicyPDF throws', async () => {
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockRejectedValueOnce(new Error('pdf generation failed'))

    const res = await GET(makeRequest() as any, params as any)
    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.error).toBe('Failed to generate PDF')
  })

  it('passes the policy object to generatePolicyPDF', async () => {
    const pdfBuffer = Buffer.from('pdf')
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockResolvedValueOnce(pdfBuffer as any)

    await GET(makeRequest() as any, params as any)
    expect(mockGeneratePDF).toHaveBeenCalledWith(mockPolicy, undefined, 'en')
  })

  it('follows the language the app names in ?locale=, when the store offers it', async () => {
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any).mockResolvedValueOnce(mockPolicy as any)
    mockGeneratePDF.mockResolvedValueOnce(Buffer.from('pdf') as any).mockResolvedValueOnce(Buffer.from('pdf') as any)

    await GET(makeRequest('?locale=hi') as any, params as any)
    expect(mockGetPolicy).toHaveBeenCalledWith('privacy-policy', 'hi')
    expect(mockGeneratePDF).toHaveBeenLastCalledWith(mockPolicy, undefined, 'hi')

    // A language the store does not offer reads in the request's own.
    await GET(makeRequest('?locale=te') as any, params as any)
    expect(mockGetPolicy).toHaveBeenLastCalledWith('privacy-policy', null)
    expect(mockGeneratePDF).toHaveBeenLastCalledWith(mockPolicy, undefined, 'en')
  })

  it("names a tenant's PDF after the store and stamps no platform seal", async () => {
    mockGetPolicy.mockResolvedValueOnce(mockPolicy as any)
    vi.mocked(getStoreLegalContext).mockResolvedValueOnce({ slug: 'acme', info: null })
    vi.mocked(storeSealForPdf).mockResolvedValueOnce(null)
    mockGeneratePDF.mockResolvedValueOnce(Buffer.from('pdf') as any)

    const res = await GET(makeRequest() as any, params as any)
    expect(res.headers.get('content-disposition')).toContain('acme-privacy-policy.pdf')
    expect(mockGeneratePDF).toHaveBeenCalledWith(mockPolicy, { seal: null }, 'en')
  })
})
