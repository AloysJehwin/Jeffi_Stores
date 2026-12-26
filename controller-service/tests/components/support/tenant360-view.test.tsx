import { describe, it, expect, vi, afterEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { render, screen, cleanup } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import Tenant360View from '@controller/components/controller/support/Tenant360View'
import { tenant360 } from './tenant360-fixtures'

afterEach(cleanup)

describe('Tenant360View', () => {
  it('renders every section', () => {
    render(<Tenant360View data={tenant360()} />)
    for (const name of ['Health', 'Provisioning', 'Plan and billing', 'Wallet', 'KYC', 'Numbers', 'Owners', 'Conversations', 'Recent messages', 'Emails']) {
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    }
    expect(screen.getAllByText('Point DNS').length).toBeGreaterThan(0)
    expect(screen.getByText('Zone not found', { selector: 'span' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry provisioning' })).toBeTruthy()
    expect(screen.getByText('Asha Rao', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText('₹1,499')).toBeTruthy()
  })

  it('says the fleet is unknown and the store database unreachable', () => {
    render(<Tenant360View data={tenant360()} />)
    expect(screen.getByText("Unknown: the fleet couldn't be read")).toBeTruthy()
    expect(screen.getByText("Couldn't reach the store's database.")).toBeTruthy()
  })

  it('shows an empty state for no recent messages and links conversations', () => {
    render(<Tenant360View data={tenant360({ recentMessages: [] })} />)
    expect(screen.getByText("The store hasn't sent any messages yet.")).toBeTruthy()
    expect(screen.getByRole('link', { name: /Asha Rao/ }).getAttribute('href')).toBe('/support?c=c1')
  })

  it('flags a wallet below its minimum', () => {
    render(<Tenant360View data={tenant360()} />)
    expect(screen.getByText('₹40').className).toContain('text-red-600')
    expect(screen.getByText('Below the ₹100 minimum')).toBeTruthy()
  })

  it('disables the trial extension on autopay with the reason, and the unavailable resend', () => {
    render(<Tenant360View data={tenant360()} />)
    const extend = screen.getAllByRole('button', { name: 'Extend trial' })
    expect((extend[0] as HTMLButtonElement).disabled).toBe(false)
    expect((extend[1] as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/first charge is fixed/)).toBeTruthy()
    expect((screen.getByRole('button', { name: /Resend Verification/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('The application was not approved yet')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Resend Welcome/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('handles a store with no wallet, job, subscription or owners', () => {
    render(
      <Tenant360View
        data={tenant360({
          wallet: null,
          owners: [],
          numbers: [],
          conversations: [],
          emails: [],
          billing: { subscription: null, monthlyPaise: 0, lines: [], trials: [] },
          provisioning: { job: null, runStatus: null, progress: null, steps: [], canRetry: false },
        })}
      />,
    )
    expect(screen.getByText('This store has no wallet.')).toBeTruthy()
    expect(screen.getByText('No provisioning job on record.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry provisioning' })).toBeNull()
  })
})
