import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const s = vi.hoisted(() => ({ films: true }))

vi.mock('server-only', () => ({}))
vi.mock('@controller/lib/ecom/seo', () => ({ ecomMetadata: (m: unknown) => m }))
vi.mock('@controller/app/(ecom)/ecom/_sections/plan-facts', () => ({
  loadPlanFacts: async () => ({ plans: [{ slug: 'grow' }], matrix: {}, fromInr: 499 }),
  domainAnswer: (_t: unknown, plans: unknown[]) => `domains for ${plans.length} plan`,
  fromLabel: () => 'Rs 499',
}))
vi.mock('@controller/app/(ecom)/ecom/_sections/Faq', () => ({
  default: ({ domainAnswer, pricingNote }: { domainAnswer: string; pricingNote: string }) => <p>{`faq: ${domainAnswer} / ${pricingNote}`}</p>,
}))
vi.mock('@controller/app/(ecom)/ecom/_demo/DemoVideos', () => ({
  FilmSound: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  FilmRow: ({ films, cols }: { films: { id: string }[]; cols?: number }) => <p>{`films ${films.map(f => f.id).join(',')} in ${cols}`}</p>,
}))
vi.mock('@controller/app/(ecom)/ecom/_demo/demo-videos', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/app/(ecom)/ecom/_demo/demo-videos')>()
  return { ...real, get DEMO_VIDEOS_READY() { return s.films } }
})

import EcomHelpPage, { generateMetadata } from '@controller/app/(ecom)/ecom/help/page'

const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

describe('ecom /help', () => {
  afterEach(() => {
    s.films = true
  })

  it('is the public help page in search', async () => {
    expect(await generateMetadata()).toMatchObject({ path: '/help', title: 'Help: questions, contact and films of the app' })
  })

  it('points owners at their dashboard and reported problems, everyone else at the team', async () => {
    render(await EcomHelpPage())
    expect(screen.getByRole('heading', { level: 1, name: 'How can we help?' })).toBeTruthy()
    expect(href('Open your dashboard')).toBe('/dashboard')
    expect(href('Reported problems')).toBe('/dashboard/problems')
    expect(href('support@jeffistores.in')).toBe('mailto:support@jeffistores.in')
    expect(href('Start your store')).toBe('/signup')
    expect(href('Compare plans')).toBe('/pricing')
  })

  it('holds the films, the questions and what the top bar no longer lists', async () => {
    render(await EcomHelpPage())
    expect(screen.getByText('films overview,storefront,admin,campaigns in 2')).toBeTruthy()
    expect(screen.getByText(/^faq: domains for 1 plan \/ .*Rs 499/)).toBeTruthy()
    expect(href('Free tools')).toBe('/tools')
    expect(href('APIs')).toBe('/#apis')
    expect(href('Partners')).toBe('/partners')
  })

  it('leaves the films out of a build without them', async () => {
    s.films = false
    const { container } = render(await EcomHelpPage())
    expect(container.querySelector('#films')).toBeNull()
    expect(screen.queryByText(/^films /)).toBeNull()
  })
})
