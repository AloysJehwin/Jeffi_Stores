import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { addDays, istToday } from '@/lib/overview/period'

const access = vi.hoisted(() => ({
  requestAuditRefusal: vi.fn<(...a: any[]) => any>(async () => null),
  assertAuditAccess: vi.fn<(...a: any[]) => any>(async () => {}),
}))
vi.mock('@/lib/platform-audit/access', () => access)
const queries = vi.hoisted(() => ({
  AUDIT_PAGE_SIZE: 50,
  listPlatformAudit: vi.fn<(...a: any[]) => any>(async () => ({ rows: [{ id: 'admin:1' }], total: 1, capped: false })),
  listPlatformAuditRows: vi.fn<(...a: any[]) => any>(async () => [{ id: 'admin:2' }]),
  getPlatformAuditEvent: vi.fn<(...a: any[]) => any>(async () => ({ id: 'admin:1' })),
}))
vi.mock('@controller/lib/audit/queries', () => queries)
const seen = vi.hoisted(() => ({ filters: null as any, timeline: null as any }))
vi.mock('@/components/admin/kit/list-filters', () => ({
  ListFilters: (p: any) => {
    seen.filters = p
    return <div data-testid="filters" />
  },
}))
vi.mock('@controller/app/(controller)/controller/audit/_components/AuditPeriod', () => ({ default: () => <div data-testid="period" /> }))
vi.mock('@controller/app/(controller)/controller/audit/_components/AuditTimeline', () => ({
  default: (p: any) => {
    seen.timeline = p
    return <div data-testid="timeline" />
  },
}))

import AuditPage from '@controller/app/(controller)/controller/audit/page'
import Loading from '@controller/app/(controller)/controller/audit/loading'
import AuditHeader, { AUDIT_COLUMNS } from '@controller/app/(controller)/controller/audit/_components/AuditHeader'
import { loadAuditEvent, loadAuditPage } from '@controller/app/(controller)/controller/audit/actions'

/** The page streams its list from an async child inside Suspense: render that child's output in place. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve))
  if (!isValidElement(node)) return node
  const el = node as ReactElement<{ children?: ReactNode }>
  if (typeof el.type === 'function' && el.type.constructor.name === 'AsyncFunction') return resolve(await (el.type as (p: unknown) => Promise<ReactNode>)(el.props))
  if (el.props?.children === undefined) return el
  return { ...el, props: { ...el.props, children: await resolve(el.props.children) } } as ReactElement
}

const page = async (sp: Record<string, string> = {}) => render(<>{await resolve(await AuditPage({ searchParams: Promise.resolve(sp) }))}</>)

beforeEach(() => {
  access.requestAuditRefusal.mockReset().mockResolvedValue(null)
  access.assertAuditAccess.mockReset().mockResolvedValue(undefined)
  queries.listPlatformAudit.mockClear()
  queries.listPlatformAuditRows.mockClear()
  queries.getPlatformAuditEvent.mockClear()
  seen.filters = seen.timeline = null
})

describe('Audit page', () => {
  it('renders the header, period, filters and the first page over the last 7 days', async () => {
    await page({ source: 'wallet', junk: 'x' })
    expect(screen.getByRole('heading', { name: 'Audit' })).toBeInTheDocument()
    expect(screen.getByTestId('period')).toBeInTheDocument()
    expect(seen.filters).toMatchObject({ entity: 'platform.audit', exportable: true, period: true, noun: 'Events' })
    const from = addDays(istToday(), -6)
    expect(queries.listPlatformAudit).toHaveBeenCalledWith({ source: 'wallet', from })
    expect(seen.timeline).toMatchObject({ total: 1, capped: false, pageSize: 50, windowDays: 7, query: `source=wallet&from=${from}` })
  })

  it('uses the picked dates without a window note', async () => {
    await page({ from: '2026-11-01', to: '2026-11-05' })
    expect(queries.listPlatformAudit).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-05' })
    expect(seen.timeline).toMatchObject({ windowDays: null, query: 'from=2026-11-01&to=2026-11-05' })
  })

  it('refuses without reading the trail', async () => {
    access.requestAuditRefusal.mockResolvedValue('not_owner')
    await page()
    expect(screen.getByText('Not available')).toBeInTheDocument()
    expect(queries.listPlatformAudit).not.toHaveBeenCalled()
    expect(seen.filters).toBeNull()
  })

  it('has a loading state with the same header and columns', () => {
    render(<Loading />)
    expect(screen.getByRole('heading', { name: 'Audit' })).toBeInTheDocument()
    for (const c of AUDIT_COLUMNS) expect(screen.getAllByText(c).length).toBeGreaterThan(0)
    render(<AuditHeader />)
    expect(screen.getAllByText(/Who did what across the platform/).length).toBe(2)
  })
})

describe('Audit loaders', () => {
  it('re-validates the query, keeps the default window and passes the page on', async () => {
    await expect(loadAuditPage('source=kyc&junk=1', 2)).resolves.toEqual({ rows: [{ id: 'admin:2' }] })
    expect(access.assertAuditAccess).toHaveBeenCalled()
    expect(queries.listPlatformAuditRows).toHaveBeenCalledWith({ source: 'kyc', from: addDays(istToday(), -6) }, 2)
    await loadAuditPage('from=2026-10-01&to=2026-10-02', 3)
    expect(queries.listPlatformAuditRows).toHaveBeenLastCalledWith({ from: '2026-10-01', to: '2026-10-02' }, 3)
  })

  it('loads one event by id', async () => {
    await expect(loadAuditEvent('admin:1')).resolves.toEqual({ id: 'admin:1' })
    expect(queries.getPlatformAuditEvent).toHaveBeenCalledWith('admin:1')
  })

  it('reads nothing when access is refused', async () => {
    access.assertAuditAccess.mockRejectedValue(new Error('refused'))
    await expect(loadAuditPage('', 1)).rejects.toThrow('refused')
    await expect(loadAuditEvent('admin:1')).rejects.toThrow('refused')
    expect(queries.listPlatformAuditRows).not.toHaveBeenCalled()
    expect(queries.getPlatformAuditEvent).not.toHaveBeenCalled()
  })
})
