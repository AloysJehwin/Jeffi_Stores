import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('next/navigation', () => ({ usePathname: () => '/onboard/showcase', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/components/i18n/PreferredLanguageField', () => ({ default: () => null }))

import EcomNav from '@controller/app/(ecom)/ecom/EcomNav'
import OnboardShell from '@controller/app/(ecom)/ecom/onboard/OnboardShell'
import ShellLoading from '@controller/app/(ecom)/ecom/onboard/ShellLoading'

const owner = { email: 'owner@example.com', name: null }
const steps = [{ label: 'Details', icon: 'business' as const }, { label: 'Your site', icon: 'site' as const }]
const brands = () => screen.queryAllByText('Jeffi Commerce')

describe('the set-up pages', () => {
  it('show the brand once, in the top bar, loaded or loading', () => {
    const page = render(<><EcomNav owner={owner} /><OnboardShell owner={owner} heading="Lens & Light" subheading="sites-lens.jeffistores.in" steps={steps} current={0}>form</OnboardShell></>)
    expect(brands()).toHaveLength(1)
    expect(screen.getByRole('banner').contains(brands()[0])).toBe(true)
    // The rail starts below that bar.
    expect(page.container.querySelector('aside')!.className).toMatch(/\btop-14\b/)
    expect(screen.getByText('sites-lens.jeffistores.in')).toBeTruthy()
    page.unmount()
    render(<><EcomNav owner={owner} /><ShellLoading steps={steps}>form</ShellLoading></>)
    expect(brands()).toHaveLength(1)
  })

  it("the phone's menu covers the top bar, so it carries the brand itself", () => {
    render(<OnboardShell owner={owner} heading="Lens & Light" steps={steps} current={0}>form</OnboardShell>)
    fireEvent.click(screen.getByRole('button', { name: 'Step 1 of 2' }))
    expect(within(screen.getByRole('dialog')).getAllByText('Jeffi Commerce')).toHaveLength(1)
  })

  it('a card without a name of its own says its title once', () => {
    render(<OnboardShell owner={owner} heading="Your Showcase" subheading="Your Showcase" steps={steps} current={0}>form</OnboardShell>)
    expect(screen.getAllByText('Your Showcase')).toHaveLength(1)
  })

  it('have one menu button on a phone, and the step named in the page only', () => {
    render(<><EcomNav owner={owner} /><OnboardShell owner={owner} heading="Your site" steps={steps} current={1}><h1>Your site</h1></OnboardShell></>)
    const bar = screen.getByRole('button', { name: 'Step 2 of 2' }).parentElement!
    expect(within(bar).getAllByRole('button')).toHaveLength(1)
    expect(within(bar).queryByText('Your site')).toBeNull()
  })
})
