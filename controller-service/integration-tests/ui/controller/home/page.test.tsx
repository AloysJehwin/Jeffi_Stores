import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({
  controllerViewer: vi.fn(),
  controllerPageSession: vi.fn(),
  getAttention: vi.fn(),
  getRevenue: vi.fn(),
  getStores: vi.fn(),
}))
vi.mock('@controller/lib/auth/controller-viewer', () => ({ controllerViewer: m.controllerViewer }))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageSession: m.controllerPageSession }))
vi.mock('@controller/app/(controller)/controller/_components/overview/data', () => ({ getAttention: m.getAttention, getRevenue: m.getRevenue, getStores: m.getStores }))
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('@controller/components/controller/home/ControllerHome', () => ({ default: (p: any) => <pre data-testid="home">{JSON.stringify(p)}</pre> }))

import ControllerHomePage from '@controller/app/(controller)/controller/(home)/page'

const read = async () => JSON.parse((render(await ControllerHomePage()), screen.getByTestId('home')).textContent!)
const attn = (key: string, severity: string, count: number, href: string) => ({ key, severity, title: `${count} x`, count, href })

beforeEach(() => {
  m.controllerViewer.mockResolvedValue({ email: 'asha@x.test', name: 'Asha Rao' })
  m.controllerPageSession.mockResolvedValue({ role: 'administrator', scopes: null, preset: null })
  m.getAttention.mockResolvedValue([attn('pending_approval', 'warning', 2, '/approvals'), attn('store_down', 'critical', 1, '/store-status/s1')])
  m.getRevenue.mockResolvedValue({ total: { cur: 900 } })
  m.getStores.mockResolvedValue({ signups: { cur: 4 } })
})

describe('controller Home page', () => {
  it('404s without a controller viewer', async () => {
    m.controllerViewer.mockResolvedValue(null)
    await expect(ControllerHomePage()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('hands the first name, attention groups, today and the shortcuts to Home', async () => {
    const p = await read()
    expect(p.name).toBe('Asha')
    expect(['morning', 'afternoon', 'evening']).toContain(p.period)
    expect(p.groups.map((g: any) => g.id)).toEqual(['approvals', 'down'])
    expect(p.needs.map((n: any) => n.key)).toEqual(['pending_approval', 'store_down'])
    expect(p.today).toEqual({ revenue: 900, signups: 4 })
    expect(p.jump.map((j: any) => j.path)).toEqual(['/tenants', '/approvals', '/support', '/billing', '/instances', '/team'])
  })

  it('leaves out items and shortcuts the member’s scopes do not open', async () => {
    m.controllerPageSession.mockResolvedValue({ role: 'support', scopes: null, preset: null })
    const p = await read()
    expect(p.needs.map((n: any) => n.key)).toEqual(['pending_approval', 'store_down'])
    expect(p.jump.map((j: any) => j.path)).not.toContain('/billing')
    expect(p.jump.map((j: any) => j.path)).toContain('/support')
  })

  it('still renders when the loaders fail, without today’s numbers', async () => {
    m.getAttention.mockRejectedValue(new Error('db'))
    m.getRevenue.mockRejectedValue(new Error('db'))
    const p = await read()
    expect(p.groups).toEqual([])
    expect(p.today).toBeNull()
  })
})
