import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { json } from './fixtures'

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite , RequireAi: ({ children }: any) => <>{children}</> }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import { BusinessProfileBlock, CatalogBlock } from '@/components/admin/whatsapp/app/BusinessSections'

const PROFILE = { about: 'Hello there', description: 'Shop', email: 'shop@example.com', websites: ['https://shop.example.com'], vertical: 'RETAIL' }
const NAME = { verified_name: 'Jeffi Shop', name_status: 'APPROVED' }
const COMMERCE = { connected: [], settings: { is_cart_enabled: true, is_catalog_visible: false }, suggested: { id: '111', name: 'Store catalog' }, available: [] }

const fetchMock = vi.fn()
const calls = (method: string) => fetchMock.mock.calls.filter(c => c[1]?.method === method)

beforeEach(() => {
  canWrite = true
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : {}
    if (url.endsWith('/profile/name')) return json({ name: { ...NAME, new_display_name: body.name, new_name_status: 'PENDING_REVIEW' } })
    if (url.endsWith('/profile')) return json(init?.method === 'PATCH' ? { profile: { ...PROFILE, ...body } } : { profile: PROFILE, name: NAME, verticals: ['RETAIL', 'OTHER'] })
    if (url.endsWith('/commerce')) return json(init?.method === 'POST' ? { ...COMMERCE, connected: [{ id: body.catalogId, name: 'Store catalog' }] } : COMMERCE)
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('BusinessProfileBlock', () => {
  it('loads the profile and PATCHes the edited fields for the owner', async () => {
    render(<BusinessProfileBlock owner />)
    const about = (await screen.findByLabelText(/About/)) as HTMLInputElement
    expect(about.value).toBe('Hello there')
    fireEvent.change(about, { target: { value: 'Open 9 to 9' } })
    fireEvent.click(screen.getByText('Save profile'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Business profile saved.'))
    const [url, init] = calls('PATCH')[0]
    expect(url).toBe('/api/admin/whatsapp/profile')
    expect(JSON.parse(init.body)).toMatchObject({ about: 'Open 9 to 9', websites: ['https://shop.example.com'], vertical: 'RETAIL' })
  })

  it('sends a new display name for review', async () => {
    render(<BusinessProfileBlock owner />)
    fireEvent.change(await screen.findByLabelText('New display name'), { target: { value: 'Jeffi Stores' } })
    fireEvent.click(screen.getByText('Request'))
    await waitFor(() => expect(screen.getByText(/Requested: Jeffi Stores/)).toBeTruthy())
    expect(JSON.parse(calls('POST')[0][1].body)).toEqual({ name: 'Jeffi Stores' })
  })

  it('is read-only without the write scope, even for the owner', async () => {
    canWrite = false
    render(<BusinessProfileBlock owner />)
    expect(((await screen.findByLabelText(/About/)) as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByText('Save profile') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByLabelText('New display name')).toBeNull()
    expect(screen.getByText('Only the store owner can change these.')).toBeTruthy()
  })
})

describe('CatalogBlock', () => {
  it('connects the suggested catalog for the owner', async () => {
    render(<CatalogBlock owner />)
    fireEvent.click(await screen.findByText('Connect catalog'))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Catalog connected.'))
    expect(JSON.parse(calls('POST')[0][1].body)).toEqual({ catalogId: '111' })
    expect(screen.getByText('Disconnect')).toBeTruthy()
  })

  it('hides the controls from a non-owner', async () => {
    render(<CatalogBlock owner={false} />)
    expect(await screen.findByText('Only the store owner can change the catalog.')).toBeTruthy()
    expect(screen.queryByText('Connect catalog')).toBeNull()
  })
})
