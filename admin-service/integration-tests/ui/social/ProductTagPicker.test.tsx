import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  Banner: ({ children }: any) => <div role="status">{children}</div>,
  inputCls: '',
}))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange }: any) => (
    <select aria-label="catalog" value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/admin/kit/skeleton', () => ({ Sk: () => <div>loading</div> }))

import ProductTagPicker, { PublishedTags } from '@admin/app/(admin)/admin/social-posts/ProductTagPicker'

const eligible = { ok: true, data: { connected: true, eligible: true, reason: null, catalogs: [{ id: 'c1', name: 'Main', shopName: 'Shop', productCount: 2 }] } }
const found = { ok: true, data: { products: [{ productId: 'p1', name: 'Drill', imageUrl: null, retailerId: 'S1', reviewStatus: 'approved' }] } }

beforeEach(() => {
  apiMock.mockReset().mockImplementation(async (url: string) => (url.includes('catalogId') ? found : eligible))
})

describe('ProductTagPicker', () => {
  it('shows why tagging is unavailable instead of the picker', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { connected: true, eligible: false, reason: 'No approved Instagram Shop', catalogs: [] } })
    render(<ProductTagPicker tags={[]} onChange={() => {}} />)
    expect(await screen.findByText('No approved Instagram Shop')).toBeTruthy()
    expect(screen.queryByLabelText('Search shop products')).toBeNull()
  })

  it('searches the catalog and tags a result at the centre', async () => {
    const onChange = vi.fn()
    render(<ProductTagPicker tags={[]} onChange={onChange} imageUrl="https://img/a.jpg" />)
    fireEvent.click(await screen.findByText('Drill'))
    expect(apiMock).toHaveBeenCalledWith(expect.stringContaining('catalogId=c1'))
    expect(onChange).toHaveBeenCalledWith([{ productId: 'p1', name: 'Drill', imageUrl: null, x: 0.5, y: 0.5 }])
  })

  it('places the selected tag where the image is clicked', async () => {
    const onChange = vi.fn()
    const tags = [{ productId: 'p1', name: 'Drill', x: 0.5, y: 0.5 }]
    render(<ProductTagPicker tags={tags} onChange={onChange} imageUrl="https://img/a.jpg" />)
    await screen.findByText('Drill', { selector: 'span.min-w-0' })
    fireEvent.click(screen.getByRole('button', { name: /1\. Drill/ }))
    const canvas = screen.getByTestId('tag-canvas')
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
    fireEvent.click(canvas, { clientX: 50, clientY: 25 })
    expect(onChange).toHaveBeenCalledWith([{ productId: 'p1', name: 'Drill', x: 0.25, y: 0.25 }])
  })

  it('removes a tag, and skips the image for reels', async () => {
    const onChange = vi.fn()
    render(<ProductTagPicker reel tags={[{ productId: 'p1', name: 'Drill' }]} onChange={onChange} imageUrl="https://img/a.jpg" />)
    await waitFor(() => expect(screen.getByLabelText('Remove Drill')).toBeTruthy())
    expect(screen.queryByTestId('tag-canvas')).toBeNull()
    fireEvent.click(screen.getByLabelText('Remove Drill'))
    expect(onChange).toHaveBeenCalledWith([])
  })
})

describe('PublishedTags', () => {
  it('lists the tags on a published post', async () => {
    apiMock.mockResolvedValue({ ok: true, data: { tags: [{ productId: 'p1', name: 'Drill', price: 'Rs 99', reviewStatus: 'approved' }] } })
    render(<PublishedTags postId="post-1" />)
    expect(await screen.findByText('Drill - Rs 99')).toBeTruthy()
    expect(apiMock).toHaveBeenCalledWith('/api/admin/social/product-tags?postId=post-1')
  })
})
