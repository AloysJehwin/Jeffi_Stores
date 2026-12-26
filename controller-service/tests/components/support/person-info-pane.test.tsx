import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, within } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import PersonInfoPane from '@controller/components/controller/support/PersonInfoPane'
import { tenant360 } from './tenant360-fixtures'
import { contactPane, leadPerson, personDetail, teamConv } from './support-fixtures'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

const fetchMock = vi.fn<(...a: any[]) => any>()
beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify(tenant360()), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PersonInfoPane', () => {
  it("shows an owner's store", async () => {
    render(<PersonInfoPane person={personDetail()} onClose={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Store info' })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Health' })).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/ecom/support/tenants/t1')
    expect(screen.queryByRole('group', { name: 'Contact details' })).toBeNull()
  })

  it('shows the lead behind a Team chat, and closes', () => {
    const onClose = vi.fn()
    render(<PersonInfoPane person={leadPerson()} onClose={onClose} />)
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeTruthy()
    expect(screen.getByText('+15555550142')).toBeTruthy()
    expect(screen.getByText('Asked for a callback')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close store info' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('switches between the store and the lead when the person has both', async () => {
    render(<PersonInfoPane person={personDetail({ team: teamConv(), teamConversationIds: ['w1'], contact: contactPane() })} onClose={() => {}} />)
    const panes = within(screen.getByRole('group', { name: 'Contact details' }))
    expect(panes.getByRole('button', { name: 'Store info' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByRole('heading', { name: 'Health' })).toBeTruthy()
    fireEvent.click(panes.getByRole('button', { name: 'Contact' }))
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Store info' })).toBeNull()
    expect(screen.getByText('Asked for a callback')).toBeTruthy()
    fireEvent.click(panes.getByRole('button', { name: 'Store info' }))
    expect(screen.getByRole('heading', { name: 'Store info' })).toBeTruthy()
  })

  it('has no store to show before the person loads', () => {
    render(<PersonInfoPane person={null} onClose={() => {}} />)
    expect(screen.getByText(/Not linked to a store yet/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
