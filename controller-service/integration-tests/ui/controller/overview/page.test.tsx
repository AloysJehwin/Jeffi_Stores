import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ controllerViewer: vi.fn() }))
vi.mock('@controller/lib/auth/controller-viewer', () => m)
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('@controller/app/(controller)/controller/_components/overview/OverviewBody', () => ({
  OverviewBody: ({ period }: any) => <div data-testid="body">{JSON.stringify(period)}</div>,
}))

import ControllerOverviewPage from '@controller/app/(controller)/controller/overview/page'
import Loading from '@controller/app/(controller)/controller/overview/loading'
import { useTranslations } from 'next-intl'
import { HEADER_ICON } from '@controller/app/(controller)/controller/_components/overview/header'
import { KPI_LABELS } from '@controller/app/(controller)/controller/_components/overview/skeletons'

const t = useTranslations('controller.console')
const DESCRIPTION = t('overview.glance')

const sp = (o: Record<string, string | string[] | undefined>) => ({ searchParams: Promise.resolve(o) })

describe('ControllerOverviewPage', () => {
  beforeEach(() => {
    m.controllerViewer.mockResolvedValue({ email: 'owner@x.test', name: 'Asha' })
  })

  it('404s when there is no controller viewer', async () => {
    m.controllerViewer.mockResolvedValue(null)
    await expect(ControllerOverviewPage(sp({}))).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('greets the viewer under the Overview header', async () => {
    render(await ControllerOverviewPage(sp({})))
    expect(screen.getByText('Overview')).toBeInTheDocument()
    expect(screen.getByText(`Welcome back, Asha. ${DESCRIPTION}`)).toBeInTheDocument()
  })

  it('hands the period parsed from searchParams to the body', async () => {
    render(await ControllerOverviewPage(sp({ from: '2026-11-01', to: '2026-11-07' })))
    expect(JSON.parse(screen.getByTestId('body').textContent!)).toEqual({ from: '2026-11-01', to: '2026-11-07' })
  })

  it('uses the first value of a repeated param', async () => {
    render(await ControllerOverviewPage(sp({ from: ['2026-11-02', '2026-11-09'], to: ['2026-11-05'] })))
    expect(JSON.parse(screen.getByTestId('body').textContent!)).toEqual({ from: '2026-11-02', to: '2026-11-05' })
  })

  it('falls back to a default period for missing or bad dates', async () => {
    render(await ControllerOverviewPage(sp({ from: 'junk' })))
    const p = JSON.parse(screen.getByTestId('body').textContent!)
    expect(p.from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(p.from <= p.to).toBe(true)
  })
})

describe('header constants', () => {
  it('describes the page and its three groups', () => {
    expect(DESCRIPTION).toBe('The platform and its stores at a glance.')
    expect(['money', 'usage', 'activity'].map(g => t(`overview.groups.${g}.title`))).toEqual(['Stores & money', 'Usage & infrastructure', 'Activity'])
    expect(HEADER_ICON).toBeTruthy()
  })
})

describe('Overview loading', () => {
  it('is a busy status region with the real header', () => {
    render(<Loading />)
    expect(screen.getByRole('status', { name: 'Loading Overview' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Overview')).toBeInTheDocument()
    expect(screen.getByText(DESCRIPTION)).toBeInTheDocument()
  })

  it('shows the real KPI labels and card titles', () => {
    render(<Loading />)
    for (const l of KPI_LABELS) expect(screen.getAllByText(l).length).toBeGreaterThan(0)
    for (const t of ['Platform revenue', 'Needs attention', 'Stores', 'Revenue by stream', 'Wallet top-ups vs spend', 'Messages sent', 'AI usage', 'Infrastructure']) {
      expect(screen.getAllByText(t).length).toBeGreaterThan(0)
    }
  })

  it('shows quick links and the group labels', () => {
    render(<Loading />)
    expect(screen.getByRole('navigation', { name: 'Quick links' })).toBeInTheDocument()
    expect(screen.getByText(t('overview.groups.money.title'))).toBeInTheDocument()
    expect(screen.getByText(t('overview.groups.usage.title'))).toBeInTheDocument()
  })
})
