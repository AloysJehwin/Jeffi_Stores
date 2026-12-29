import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

// The studio's build step once the page is built: a Showcase is designed again free while its free design is unused;
// after it there is no paid redesign (a new design is the custom one), while a store's page is still designed again at
// the price of its changes.

const m = vi.hoisted(() => ({ toast: vi.fn(), confirm: vi.fn(async (_o: { message: string; confirmLabel: string }) => false) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: m.toast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => m.confirm }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<any>()), studioGet: vi.fn(async () => null), studioPost: vi.fn(), studioStream: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/StudioPreview', () => ({ default: () => <div>The preview</div>, DeviceToggle: () => null, usePreviewDevice: () => ['desktop', () => {}] }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/VisualStudio', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/PageAssembling', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/PlanStep', () => ({ pageName: (_t: unknown, label: string) => label }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/ImageField', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/usePictureDesk', () => ({ SpotDialog: () => null, spotIn: () => null }))
vi.mock('@/components/admin/site-builder/CodeContentFields', () => ({ default: () => null }))

import BuildStep from '@controller/app/(ecom)/ecom/onboard/_studio/BuildStep'
import { studioStream } from '@controller/app/(ecom)/ecom/onboard/_studio/api'

const direction = { id: 'd1', name: 'Ink and paper', theme: { primary: '#1f3a5f', accent: '#d08c2e', neutral: '#57534e' }, feel: 'editorial', layoutFeel: 'Wide rows', rationale: '', fontsHref: '' }
const allowance = { free: 'used', helpLeft: 30, correctionsLeft: 0, correctionsPerWeek: 1, correctionPriceInr: 20, correctionUnits: { tweak: 1, page: 5 } }
const view = (product: 'showcase' | 'store', more: Record<string, unknown> = {}) => {
  const home = product === 'showcase' ? 'showcase:home' : 'store:home'
  return {
    ai: { available: true },
    session: {
      id: 's1', product, status: 'ready', answers: {}, brief: { storeName: 'Werkbank Café' }, directions: [direction], direction, progress: null,
      plan: { pages: [{ key: home, label: 'Home', enabled: true, sections: [] }], themed: [] }, pages: { [home]: { sections: [] } },
    },
    allowance: { ...allowance, ...more },
  } as any
}
const draw = (v: ReturnType<typeof view>) => render(<BuildStep view={v} onView={vi.fn()} autoStart={false} onBack={vi.fn()} />)

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ enabled: false }) })))
})
afterEach(() => vi.unstubAllGlobals())

describe('BuildStep: designing the page again', () => {
  it('a Showcase whose free design is used has no paid redesign', async () => {
    draw(view('showcase', { paid: { priceInr: 199 } }))
    expect(await screen.findByRole('button', { name: /Change a section/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Design this page again/ })).toBeNull()
    expect(screen.queryByText(/199/)).toBeNull()
  })

  it('a Showcase whose free design is unused is designed again free', async () => {
    draw(view('showcase', { free: 'available' }))
    expect(await screen.findByRole('button', { name: 'Design this page again · Free' })).toBeTruthy()
  })

  it('a store’s page is designed again at the price of its changes', async () => {
    draw(view('store'))
    expect(await screen.findByRole('button', { name: /Design this page again · ₹100/ })).toBeTruthy()
  })

  const usd = (amount: number) => ({ amount, currency: 'USD', text: `$${amount.toFixed(2)}` })
  it.each([
    ['rupees', {}, '₹20', '₹100', { priceInr: 20 }, { chargedInr: 100 }],
    ['the wallet’s own currency', { correctionPrice: usd(0.3) }, '$0.30', '$1.50', { price: { amount: 0.3, currency: 'USD' } }, { charged: usd(1.5) }],
  ])('a paid change is asked for, sent and confirmed in %s', async (_name, more, each, total, sent, took) => {
    m.confirm.mockResolvedValueOnce(true)
    vi.mocked(studioStream).mockImplementationOnce(async (_path, _body, onEvent) => onEvent('page-done', took))
    draw(view('store', more))
    fireEvent.click(await screen.findByRole('button', { name: `Design this page again · ${total}` }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(`Your new page is ready. ${total} was charged to your wallet.`, 'success'))
    expect(m.confirm.mock.calls[0][0].message).toContain(`5 changes at ${each} each: ${total} from your AI wallet`)
    expect(m.confirm.mock.calls[0][0].confirmLabel).toBe(`Design again · ${total}`)
    expect(vi.mocked(studioStream).mock.calls[0].slice(0, 2)).toEqual(['regenerate-page', { page: 'store:home', ...sent }])
  })

  it.each([
    ['rupees', {}, { priceInr: 199 }],
    ['the wallet’s own currency', { price: usd(2.5) }, { price: { amount: 2.5, currency: 'USD' } }],
  ])('a build the wallet pays for carries the price that was shown, in %s', async (_name, more, sent) => {
    render(<BuildStep view={view('showcase', { paid: { priceInr: 199, ...more } })} onView={vi.fn()} autoStart onBack={vi.fn()} />)
    await waitFor(() => expect(studioStream).toHaveBeenCalledWith('generate', { expect: 'paid', ...sent }, expect.any(Function)))
  })
})
