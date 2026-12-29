import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import SitesList from '@controller/app/(ecom)/ecom/dashboard/showcase/SitesList'

const site = (o: Partial<ShowcaseConsoleState>): ShowcaseConsoleState => ({
  id: 'a1', slug: 'acme', name: 'Acme', status: 'live', pauseReason: null, host: 'site-acme.jeffistores.in', url: 'https://site-acme.jeffistores.in', previewUrl: 'https://site-acme.jeffistores.in?jeffi_preview=1',
  hasPage: true, publishedAt: '2026-11-01T00:00:00Z', paidUntil: '2026-12-01T00:00:00Z', renew: true, lastChargeError: null,
  unreadLeads: 0, priceInr: 200, monthlyInr: 200, free: true, lapsed: false, due: false, pausesOn: null,
  trialEndsAt: '2026-12-01T00:00:00Z', lineStatus: 'trial', onSubscription: false, subscriptionStatus: null,
  autopay: false, checkoutUrl: null, endsAt: null, graceUntil: null, ...o,
})

const hrefs = (li: HTMLElement) => within(li).getAllByRole('link').map(a => a.getAttribute('href'))

describe('SitesList', () => {
  it('shows one row for a single live site: its next step in the site page’s words, a preview that opens the site, its links', () => {
    render(<SitesList sites={[site({ unreadLeads: 2 })]} tenantSlug="ecom" />)
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('Free until 1 Dec 2026')).toBeTruthy()
    expect(within(rows[0]).getByRole('link', { name: 'Pay to keep your site live' }).getAttribute('href')).toBe('/dashboard/showcase/a1?tenant=ecom#next-step')
    expect(within(rows[0]).getByText('2 new')).toBeTruthy()
    expect(within(rows[0]).getByRole('link', { name: /site-acme\.jeffistores\.in/ }).getAttribute('href')).toBe('https://site-acme.jeffistores.in?jeffi_preview=1')
    const open = within(rows[0]).getByRole('link', { name: 'Open Acme in a new tab' })
    expect(open.getAttribute('href')).toBe('https://site-acme.jeffistores.in?jeffi_preview=1')
    expect(open.getAttribute('target')).toBe('_blank')
    // A phone sees only the top of the preview, so the step stays in the first screen.
    expect(rows[0].querySelector('.max-md\\:max-h-32')).not.toBeNull()
    expect(hrefs(rows[0])).toEqual(
      expect.arrayContaining([
        '/dashboard/showcase/a1/edit?tenant=ecom',
        '/dashboard/showcase/a1/leads?tenant=ecom',
        '/dashboard/showcase/a1/analytics?tenant=ecom',
        '/dashboard/showcase/a1/domain?tenant=ecom',
        '/dashboard/showcase/a1?tenant=ecom',
        '/dashboard/showcase/a1?tenant=ecom#next-step',
      ]),
    )
  })

  it('lists two sites; a draft continues in the builder, a paused one says why', () => {
    render(
      <SitesList
        sites={[site({ id: 'b2', name: 'Beta', status: 'draft', paidUntil: null, publishedAt: null, free: false }), site({ status: 'paused', pauseReason: 'unpaid', free: false, lapsed: true, paidUntil: '2026-11-20T00:00:00Z' })]}
        tenantSlug="ecom"
      />,
    )
    const [draft, paused] = screen.getAllByRole('listitem')
    expect(within(draft).getByText('Draft')).toBeTruthy()
    expect(within(draft).getByRole('link', { name: 'Make your site live' }).getAttribute('href')).toBe('/dashboard/showcase/b2?tenant=ecom#next-step')
    expect(within(draft).queryByRole('link', { name: /in a new tab/ })).toBeNull()
    expect(within(draft).getByRole('link', { name: /Continue setting up/ }).getAttribute('href')).toBe('/onboard/showcase?site=b2')
    expect(hrefs(draft)).not.toContain('/dashboard/showcase/b2/edit?tenant=ecom')
    expect(within(paused).getByText('Offline · unpaid')).toBeTruthy()
    expect(within(paused).getByText('Free trial ended')).toBeTruthy()
    expect(within(paused).getByRole('link', { name: 'Keep your site live' }).getAttribute('href')).toBe('/dashboard/showcase/a1?tenant=ecom#next-step')
    expect(within(paused).getByRole('link', { name: /Edit/ }).getAttribute('href')).toBe('/dashboard/showcase/a1/edit?tenant=ecom')
  })

  it('names the month autopay will take: in rupees, or in the bill’s own currency and never a converted figure', () => {
    const set = { autopay: true, monthlyInr: 299 }
    const dollars = { amount: 3, currency: 'USD', text: '$3' }
    render(
      <SitesList
        sites={[site(set), { ...site({ ...set, id: 'b2' }), price: dollars, monthly: { amount: 4.5, currency: 'USD', text: '$4.50' } }, { ...site({ ...set, id: 'c3' }), price: dollars }]}
        tenantSlug="ecom"
      />,
    )
    const [rupees, usd, unknown] = screen.getAllByRole('listitem').map(li => li.textContent)
    expect(rupees).toContain('Autopay set · ₹299/month after')
    expect(usd).toContain('Autopay set · $4.50/month after')
    expect(unknown).toContain('Autopay on')
    expect(unknown).not.toMatch(/₹|299/)
  })

  it('points a site with a new version from a call to its page, and says where it stands', () => {
    const rev = { id: 'r1', status: 'ready' as const, source: 'call' as const, asked: [], createdAt: '2026-12-09T10:00:00Z', readyAt: '2026-12-09T10:03:00Z' }
    render(<SitesList sites={[site({}), site({ id: 'b2', name: 'Beta' })]} tenantSlug="ecom" revisions={{ a1: rev, b2: { ...rev, status: 'building', readyAt: null } }} />)
    const [first, second] = screen.getAllByRole('listitem')
    expect(within(first).getByRole('link', { name: /New version ready to review/ }).getAttribute('href')).toBe('/dashboard/showcase/a1?tenant=ecom')
    expect(within(second).getByRole('link', { name: /New version being made/ }).getAttribute('href')).toBe('/dashboard/showcase/b2?tenant=ecom')
  })
})
