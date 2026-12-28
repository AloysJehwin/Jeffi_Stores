import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'

const gate = vi.hoisted(() => ({ supportPageGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
vi.mock('@controller/components/controller/support/SupportTabs', () => ({
  default: (p: Record<string, unknown>) => <div data-testid="tabs" data-props={JSON.stringify(p)} />,
}))

import SupportPage from '@controller/app/(controller)/controller/support/page'
import Loading from '@controller/app/(controller)/controller/support/loading'

afterEach(cleanup)
beforeEach(() => gate.supportPageGate.mockReset().mockResolvedValue({ adminId: 'a1', controllerUserId: null, name: 'Asha Menon', email: 'a@x.com', scopes: [] }))

describe('SupportPage', () => {
  it('renders the full-page app with no header and passes the controller user and the search params to the tabs', async () => {
    render(await SupportPage({ searchParams: Promise.resolve({ c: 'c9', tab: 'canned' }) }))
    expect(gate.supportPageGate).toHaveBeenCalledWith('read')
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.getByTestId('tabs').parentElement?.className).toContain('h-full min-h-0')
    expect(JSON.parse(screen.getByTestId('tabs').getAttribute('data-props')!)).toEqual({ me: null, meName: 'Asha Menon', initialId: 'c9', initialTab: 'canned', initialIncident: null })
  })

  it('opens an incident from ?tab=incidents&i=', async () => {
    render(await SupportPage({ searchParams: Promise.resolve({ tab: 'incidents', i: ['i1', 'i2'] }) }))
    expect(JSON.parse(screen.getByTestId('tabs').getAttribute('data-props')!)).toMatchObject({ initialTab: 'incidents', initialIncident: 'i1' })
  })

  it('defaults to the inbox with no conversation', async () => {
    render(await SupportPage({ searchParams: Promise.resolve({}) }))
    expect(JSON.parse(screen.getByTestId('tabs').getAttribute('data-props')!)).toMatchObject({ initialId: null, initialTab: 'inbox' })
  })
})

describe('support loading', () => {
  it('renders the three-pane skeleton', () => {
    render(<Loading />)
    expect(screen.getByLabelText('Loading Support').getAttribute('aria-busy')).toBe('true')
  })
})
