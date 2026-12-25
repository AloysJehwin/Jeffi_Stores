import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { tenant360 } from './tenant360-fixtures'
import TenantInfoPane from '@controller/components/controller/support/TenantInfoPane'
import type { OwnerConversation } from '@controller/lib/owner-support/types'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

const now = new Date().toISOString()
const conv = (o: Partial<OwnerConversation> = {}): OwnerConversation => ({
  id: 'c1', ownerId: 'o1', ownerName: 'Asha Rao', ownerEmail: 'asha@example.com', tenantId: 't1', tenantName: 'Latte Cafe', tenantSlug: 'latte-cafe',
  channel: 'whatsapp', subject: null, contactName: null, contactPhone: '+919900000001', contactEmail: null, status: 'open',
  assigneeId: null, assigneeName: null, waWindowOpen: true, unread: 0, lastMessageAt: now, lastMessage: null, createdAt: now, ...o,
})

const fetchMock = vi.fn<(...a: any[]) => any>()
beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify(tenant360()), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TenantInfoPane', () => {
  it('loads Tenant 360 for the linked store and links to the full page', async () => {
    render(<TenantInfoPane conv={conv()} onClose={() => {}} />)
    expect(await screen.findByRole('link', { name: 'Tenant 360 page' })).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/ecom/support/tenants/t1')
    expect(screen.getByRole('link', { name: 'Tenant 360 page' }).getAttribute('href')).toBe('/support/tenants/t1')
    expect(screen.getByRole('heading', { name: 'Health' })).toBeTruthy()
  })

  it('explains an unlinked conversation without fetching', () => {
    render(<TenantInfoPane conv={conv({ tenantId: null, tenantName: null })} onClose={() => {}} />)
    expect(screen.getByText(/Not linked to a store yet/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows a load failure and closes', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }))
    const onClose = vi.fn()
    render(<TenantInfoPane conv={conv()} onClose={onClose} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close store info' }))
    expect(onClose).toHaveBeenCalled()
  })
})
