import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import ChannelsTab, { type ChannelsTabProps } from '@/components/admin/product-form/ChannelsTab'

vi.mock('@/components/admin/channels/ProductOnChannels', () => ({ default: (p: { productId: string; active: boolean; version: number }) => <div>{`channels of ${p.productId}, ${p.active}, ${p.version}`}</div> }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const check = {
  channels: [
    {
      channel: 'amazon',
      kind: 'general',
      mode: 'family',
      productType: null,
      groups: [{ standalone: false, fixed: [], theme: null }],
      notes: [],
      issues: [{ channel: 'amazon', field: 'images', code: 'no_image', severity: 'error', message: 'Add a main image', place: 'media' }],
    },
  ],
  business: { name: 'Acme Tools', address: '1 Main Road' },
}

function mount(over: Partial<ChannelsTabProps> = {}) {
  const props: ChannelsTabProps = {
    productId: 'p1',
    active: true,
    refreshKey: 0,
    standardAttributes: {},
    onAttributeChange: vi.fn(),
    variantAxis: '',
    subVariantAxis: '',
    onVariantAxisChange: vi.fn(),
    onSubVariantAxisChange: vi.fn(),
    hasVariants: false,
    hasSubVariants: false,
    variantLabel: '',
    subVariantLabel: '',
    categoryNames: [],
    getField: () => '',
    setField: vi.fn(),
    goToTab: vi.fn(),
    ...over,
  }
  render(<ChannelsTab {...props} />)
  return props
}

describe('ChannelsTab', () => {
  it('says the check runs after the first save', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    mount({ productId: null })
    expect(screen.getByText(/after the first save/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByText(/^channels of/)).toBeNull()
  })

  it('has the switches of the sales channels for a saved product', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(check))))
    mount({ refreshKey: 3 })
    expect(screen.getByText('channels of p1, true, 3')).toBeTruthy()
  })

  it('shows an issue and sends its fix link to the right tab', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(check))))
    const p = mount()
    await waitFor(() => expect(screen.getByText('Add a main image')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: /Fix in Images & media/ }))
    expect(p.goToTab).toHaveBeenCalledWith('media')
  })

  it('fills only the empty manufacturer and packer fields from the business', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(check))))
    const values: Record<string, string> = { manufacturer_name: 'Own Maker' }
    const p = mount({ getField: k => values[k] ?? '' })
    const btn = await screen.findByRole('button', { name: 'Use my business address' })
    fireEvent.click(btn)
    const set = (p.setField as ReturnType<typeof vi.fn>).mock.calls
    expect(set).toContainEqual(['manufacturer_address', '1 Main Road'])
    expect(set).toContainEqual(['packer_name', 'Acme Tools'])
    expect(set.some(([k]) => k === 'manufacturer_name')).toBe(false)
  })
})
