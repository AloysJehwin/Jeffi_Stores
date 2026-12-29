import { describe, it, expect, vi, beforeEach } from 'vitest'

const { findStock, copyStock, generateImage, runPaid, canPay, inWallet, setRate, priceFor, storeTerms, fixPrices, walletTenant, workspace, creditDue, PaidError } = vi.hoisted(() => {
  class PaidError extends Error {
    constructor(public code: string, public status: number, public balanceInr = 0, public neededInr = 0) {
      super(code)
    }
  }
  return {
    findStock: vi.fn(), copyStock: vi.fn(), generateImage: vi.fn(), runPaid: vi.fn(), canPay: vi.fn(), inWallet: vi.fn(), setRate: vi.fn(), priceFor: vi.fn(), storeTerms: vi.fn(), fixPrices: vi.fn(),
    walletTenant: vi.fn(), workspace: vi.fn(), creditDue: vi.fn(async () => true), PaidError,
  }
})
vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/stock', () => ({ findStock, copyStock }))
vi.mock('@/lib/ai/media', () => ({ generateImage }))
vi.mock('@/lib/ai/paid-generation', () => ({ runPaidGeneration: runPaid, PaidGenerationError: PaidError }))
vi.mock('@/lib/payments/wallet', () => ({ walletCanPay: canPay, getWalletBalance: inWallet, setWalletRate: setRate }))
vi.mock('@controller/lib/region/item-price', () => ({ itemPriceFor: priceFor }))
vi.mock('@controller/lib/region/country-prices', () => ({ storeTerms, fixTenantPrices: fixPrices }))
vi.mock('@/lib/site/studio/element-ai', () => ({ SIZE: { wide: [1536, 864], landscape: [1344, 1008], portrait: [960, 1200], square: [1024, 1024] } }))
vi.mock('@/lib/showcase/workspace', () => ({ ensureShowcaseWorkspace: workspace, welcomeCreditDue: creditDue }))
vi.mock('@/lib/tenant-registry/tenants', () => ({ SIGNUP_CREDIT_INR: 100 }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: walletTenant }))
vi.mock('@controller/lib/showcase-builder/build', () => ({ WALLET_URL: '/dashboard/wallet' }))

import { makePicture, photoQuery, pickPhoto, picturePrice, searchPhotos } from '@controller/lib/showcase-builder/pictures'

const hit = (provider: 'pexels' | 'pixabay', id: string, over = {}) => ({
  provider, id, url: `https://images.pexels.com/${id}.jpeg?w=1920`, width: 1920, height: 1280, alt: 'Cake', photographer: 'S. Iyer', photographerUrl: null, pageUrl: `https://x.test/${id}`, ...over,
})
const site = { id: 'site-1', slug: 'brownies', business: { name: 'Brownie House', profession: 'Home baker' } } as any
const rupees = (amount: number) => ({ amount, currency: 'INR', text: `₹${amount}` })

beforeEach(() => {
  vi.clearAllMocks()
  walletTenant.mockResolvedValue('t-1')
  creditDue.mockResolvedValue(true)
  canPay.mockResolvedValue({ ok: true, balance: 100, floor: 0, unlimited: false, shortInr: 0 })
  inWallet.mockResolvedValue({ balance: 100, minBalance: 0, currency: 'INR', unlimited: false })
  setRate.mockResolvedValue({ ok: true, moved: 0 })
  priceFor.mockResolvedValue({ amount: 20, currency: 'INR' })
  runPaid.mockImplementation(async (_o: unknown, fn: () => Promise<unknown>) => ({ result: await fn(), chargedInr: 20 }))
  generateImage.mockResolvedValue({ images: [{ url: 'https://cdn.test/made.webp' }] })
})

describe('free photos', () => {
  it('keeps the words of any language and drops the rest', () => {
    expect(photoQuery('  Chocolate, Brownie!! ')).toBe('chocolate brownie')
    expect(photoQuery('चॉकलेट केक')).toBe('चॉकलेट केक')
    expect(photoQuery({})).toBe('')
  })

  it('takes both libraries in turn, with a small picture for each', async () => {
    findStock.mockImplementation(async (_q, _s, p) => (p === 'pexels' ? [hit('pexels', '1'), hit('pexels', '2')] : [hit('pixabay', '7', { thumbUrl: 'https://cdn.pixabay.com/7_640.jpg' })]))
    const photos = await searchPhotos('cake', 'landscape')
    expect(photos!.map(p => p.id)).toEqual(['pexels:1', 'pixabay:7', 'pexels:2'])
    expect(photos![0].thumb).toBe('https://images.pexels.com/1.jpeg?w=480')
    expect(photos![1].thumb).toBe('https://cdn.pixabay.com/7_640.jpg')
  })

  it('shows one library when the other is down, and says so when both are', async () => {
    findStock.mockImplementation(async (_q, _s, p) => (p === 'pexels' ? null : [hit('pixabay', '7')]))
    expect(await searchPhotos('cake', 'landscape')).toHaveLength(1)
    findStock.mockResolvedValue(null)
    expect(await searchPhotos('cake', 'landscape')).toBeNull()
  })

  it('copies only a photo found again in the same search', async () => {
    findStock.mockResolvedValue([hit('pexels', '1')])
    copyStock.mockResolvedValue({ url: 'https://cdn.test/stock/pexels-1.webp', alt: 'Cake', credit: { name: 'S. Iyer' } })
    expect(await pickPhoto('cake', 'landscape', 'pexels:1')).toMatchObject({ url: 'https://cdn.test/stock/pexels-1.webp' })
    expect(copyStock).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }), { skipGallery: true })
    expect(await pickPhoto('cake', 'landscape', 'pexels:2')).toBeNull()
    expect(await pickPhoto('cake', 'landscape', 'other:1')).toBeNull()
    expect(copyStock).toHaveBeenCalledTimes(1)
  })
})

describe('a picture made by AI', () => {
  it('says the price and whether the wallet covers it, without opening one', async () => {
    expect(await picturePrice(site)).toEqual({ priceInr: 20, price: rupees(20), topUpUrl: '/dashboard/wallet', canPay: true, balanceInr: 100, balance: rupees(100) })
    expect(priceFor).toHaveBeenCalledWith('showcase_picture', { tenantId: 't-1' })
    // No workspace yet: it opens with the welcome credit at the first paid picture.
    walletTenant.mockResolvedValue(null)
    expect(await picturePrice(site)).toMatchObject({ canPay: true, balanceInr: 100 })
    walletTenant.mockRejectedValue(new Error('db'))
    expect(await picturePrice(site)).toEqual({ priceInr: 20, price: rupees(20), topUpUrl: '/dashboard/wallet' })
    expect(workspace).not.toHaveBeenCalled()
  })

  it('promises the welcome credit only to an owner who never had a workspace; another gets the business\'s wallet now, to top up', async () => {
    walletTenant.mockResolvedValue(null)
    creditDue.mockResolvedValue(false)
    workspace.mockResolvedValue('tenant-new')
    canPay.mockResolvedValue({ ok: false, balance: 0, shortInr: 20 })
    expect(await picturePrice(site)).toEqual({ priceInr: 20, price: rupees(20), topUpUrl: '/dashboard/wallet', canPay: false, balanceInr: 0, balance: rupees(0) })
    expect(canPay).toHaveBeenLastCalledWith('tenant-new', 20)
    workspace.mockResolvedValue(null)
    expect(await picturePrice(site)).toEqual({ priceInr: 20, price: rupees(20), topUpUrl: '/dashboard/wallet' })
  })

  it('charges the flat price and makes it in the shape asked for', async () => {
    expect(await makePicture(site, 'brownies on a board', 'square', 20)).toEqual({ ok: true, url: 'https://cdn.test/made.webp', alt: 'brownies on a board', chargedInr: 20, charged: rupees(20) })
    expect(runPaid.mock.calls[0][0]).toMatchObject({ tenantId: 't-1', capInr: 20, feature: 'showcase_picture' })
    expect(runPaid.mock.calls[0][0].ref.length).toBeLessThanOrEqual(58)
    expect(generateImage).toHaveBeenCalledWith(expect.objectContaining({ width: 1024, height: 1024, skipGallery: true, prompt: expect.stringContaining('Home baker') }))
  })

  it('charges nothing for an old price, an empty wallet or one it can’t read', async () => {
    expect(await makePicture(site, 'cake', 'wide', 10)).toMatchObject({ ok: false, status: 409, code: 'price_changed' })
    canPay.mockResolvedValue({ ok: false, balance: 5, floor: 0, unlimited: false, shortInr: 15 })
    expect(await makePicture(site, 'cake', 'wide', 20)).toMatchObject({ ok: false, status: 402, code: 'wallet_low', extra: { neededInr: 15, balanceInr: 5 } })
    canPay.mockRejectedValue(new Error('db'))
    expect(await makePicture(site, 'cake', 'wide', 20)).toMatchObject({ ok: false, status: 503 })
    priceFor.mockRejectedValue(new Error('db'))
    expect(await makePicture(site, 'cake', 'wide', 20)).toEqual({ ok: false, status: 503, code: 'wallet_unavailable', extra: { topUpUrl: '/dashboard/wallet' } })
    expect(runPaid).not.toHaveBeenCalled()
  })

  it('shows and charges a country\'s own price in its currency, at the rate the wallet is shown at', async () => {
    const price = { amount: 0.25, currency: 'USD', text: '$0.25' }
    priceFor.mockResolvedValue({ amount: 0.25, currency: 'USD' })
    inWallet.mockResolvedValue({ balance: 1000, minBalance: 0, currency: 'INR', unlimited: false, shown: { currency: 'USD', perInr: 0.0132 } })
    canPay.mockResolvedValue({ ok: true, balance: 1000, floor: 0, unlimited: false, shortInr: 0 })
    runPaid.mockImplementation(async (o: { capInr: number }, fn: () => Promise<unknown>) => ({ result: await fn(), chargedInr: o.capInr }))
    expect(await picturePrice(site)).toEqual({ price, topUpUrl: '/dashboard/wallet', canPay: true, balance: { amount: 13.2, currency: 'USD', text: '$13.20' } })

    // India's price is not what was shown there.
    expect(await makePicture(site, 'cake', 'wide', 20)).toEqual({ ok: false, status: 409, code: 'price_changed', extra: { price, topUpUrl: '/dashboard/wallet' } })
    expect(await makePicture(site, 'cake', 'wide', { amount: 0.25, currency: 'USD' })).toEqual({ ok: true, url: 'https://cdn.test/made.webp', alt: 'cake', charged: price })
    expect(runPaid).toHaveBeenCalledTimes(1)
    expect(runPaid.mock.calls[0][0]).toMatchObject({ capInr: 18.94 })

    canPay.mockResolvedValue({ ok: false, balance: 10, floor: 0, unlimited: false, shortInr: 8.94 })
    expect(await makePicture(site, 'cake', 'wide', { amount: 0.25, currency: 'USD' })).toEqual({
      ok: false, status: 402, code: 'wallet_low',
      extra: { price, topUpUrl: '/dashboard/wallet', balance: { amount: 0.13, currency: 'USD', text: '$0.13' }, needed: { amount: 0.12, currency: 'USD', text: '$0.12' } },
    })
  })

  it('charges a store abroad rupees while billing there is off', async () => {
    storeTerms.mockResolvedValue({ currency: 'INR', perInr: null, inrRate: 1, set: null })
    expect(await makePicture(site, 'cake', 'wide', { amount: 20, currency: 'INR' })).toMatchObject({ ok: true, chargedInr: 20, charged: rupees(20) })
    expect(runPaid.mock.calls[0][0]).toMatchObject({ capInr: 20 })
    expect(setRate).not.toHaveBeenCalled()
    expect(fixPrices).not.toHaveBeenCalled()
  })

  it('fails inside the paid run, which gives the money back, when no picture comes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    generateImage.mockResolvedValue({ images: [] })
    expect(await makePicture(site, 'cake', 'wide', 20)).toMatchObject({ ok: false, status: 502, code: 'failed' })
    await expect(runPaid.mock.results[0].value).rejects.toThrow()
    generateImage.mockRejectedValue(Object.assign(new Error('moderation'), { status: 400 }))
    expect(await makePicture(site, 'cake', 'wide', 20)).toMatchObject({ ok: false, status: 422, code: 'words' })
    runPaid.mockRejectedValue(new PaidError('wallet_low', 402, 3, 17))
    expect(await makePicture(site, 'cake', 'wide', 20)).toMatchObject({ ok: false, status: 402, code: 'wallet_low', extra: { neededInr: 17 } })
  })
})
