import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// The studio's build step once the page is built: a Showcase is designed again free while its free design is unused;
// after it there is no paid redesign (a new design is the custom one), while a store's page is still designed again at
// the price of its changes.

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => false }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/api', async orig => ({ ...(await orig<any>()), studioGet: vi.fn(async () => null), studioPost: vi.fn(), studioStream: vi.fn() }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/StudioPreview', () => ({ default: () => <div>The preview</div>, DeviceToggle: () => null, usePreviewDevice: () => ['desktop', () => {}] }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/VisualStudio', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/PageAssembling', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/PlanStep', () => ({ pageName: (_t: unknown, label: string) => label }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/ImageField', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/_builder/usePictureDesk', () => ({ SpotDialog: () => null, spotIn: () => null }))
vi.mock('@/components/admin/site-builder/CodeContentFields', () => ({ default: () => null }))

import BuildStep from '@controller/app/(ecom)/ecom/onboard/_studio/BuildStep'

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
})
