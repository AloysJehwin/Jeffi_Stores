import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('from=2026-12-01&to=2026-12-07') }))

import { Kpi } from '@/components/admin/kit/core'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { WidgetHostContext } from '@/components/admin/widgets/stores'
import { BoardRow } from '@/components/admin/widgets/BoardRow'
import { BoardsTab, ROLE_OF } from '@/components/admin/widgets/adjust/BoardsTab'
import { DownloadMenu } from '@/components/admin/widgets/adjust/DownloadMenu'
import { Menu } from '@/components/admin/widgets/adjust/Menu'
import { fileName, resultCsv } from '@/components/admin/widgets/download'
import { withDates } from '@/components/admin/widgets/card-look'
import { TEMPLATES } from '@/lib/dashboards/templates'
import type { DashboardDoc, WidgetResult } from '@/lib/dashboards/types'
import { answer, json } from './catalog'

const AREA = 'test.board.kpis'
const BOARD: DashboardDoc = {
  id: 'd1',
  name: 'Owner view',
  description: '',
  layout: { v: 1, widgets: [{ id: 'w1', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed' }] }] },
  settings: {} as DashboardDoc['settings'],
  templateKey: 'sales',
  teamAccess: 'none',
  ownerId: 'a1',
  ownerName: 'Asha',
  mine: true,
  canEdit: true,
  updatedAt: '2026-12-28T00:00:00Z',
  area: AREA,
}

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === '/api/admin/analytics/dashboards?pages=1') return json({ dashboards: [BOARD] })
  if (url === '/api/admin/analytics/dashboards' && init?.method === 'POST') return json({ dashboard: { ...BOARD, id: 'd2', name: JSON.parse(String(init.body)).name } }, 201)
  if (url.startsWith('/api/admin/analytics/dashboards/') && init?.method === 'PATCH') return json({ dashboard: { ...BOARD, ...JSON.parse(String(init.body)) } })
  return answer(url, init)
})

beforeAll(() => {
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(cleanup)

const page = <Kpi key="a" label="Revenue" value="1" />

describe('boards of a section', () => {
  it('shows a chosen board in place of the page cards, and back', async () => {
    render(<WidgetArea area={AREA}>{page}</WidgetArea>)
    expect(screen.getByText('Revenue')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Owner view' }))
    expect(await screen.findByText('42')).toBeTruthy()
    expect(screen.queryByText('Revenue')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Standard' }))
    expect(await screen.findByText('Revenue')).toBeTruthy()
  })

  it('has no boards where the host keeps none (the controller)', async () => {
    fetchMock.mockClear()
    render(
      <WidgetHostContext.Provider value={{ layouts: '/api/controller/layouts', catalog: false }}>
        <WidgetArea area={AREA}>{page}</WidgetArea>
      </WidgetHostContext.Provider>
    )
    await act(async () => {})
    expect(screen.queryByRole('navigation', { name: 'Boards' })).toBeNull()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('dashboards'))).toBe(false)
  })

  it('makes a new board from the cards, renames the shown one, shares it with the team and asks before deleting it', async () => {
    const done = vi.fn()
    const saveAs = vi.fn(async () => null)
    const ask = vi.fn().mockResolvedValue(true)
    render(<WidgetArea area={AREA}>{page}</WidgetArea>)
    fireEvent.click(await screen.findByRole('button', { name: 'Owner view' }))
    cleanup()
    render(<BoardsTab area={AREA} kind="kpis" draft={BOARD.layout.widgets} onSaveAs={saveAs} onDone={done} ask={ask} />)
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }))
    await waitFor(() => expect(saveAs).toHaveBeenCalledWith('Board 2', BOARD.layout.widgets))
    expect(done).toHaveBeenCalled()
    fireEvent.change(screen.getAllByRole('textbox', { name: 'Name' })[0], { target: { value: 'Mine now' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => url === '/api/admin/analytics/dashboards/d1' && String(init?.body).includes('Mine now'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Can see it' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => String(init?.body) === '{"teamAccess":"view"}')).toBe(true))
    expect(Object.keys(ROLE_OF).every((k) => TEMPLATES.some((x) => x.key === k))).toBe(true)
    // The question goes through the settings' sheet (kit/in-sheet), so nothing opens over it on a phone.
    const deleted = () => fetchMock.mock.calls.some(([url, init]) => url === '/api/admin/analytics/dashboards/d1' && init?.method === 'DELETE')
    ask.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete board' }))
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Delete board' })))
    expect(deleted()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete board' }))
    await waitFor(() => expect(deleted()).toBe(true))
  })

  it('lists the boards in the row with the standard cards first', () => {
    const choose = vi.fn()
    render(<BoardRow boards={{ on: true, list: [BOARD], active: null }} onChoose={choose} />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Standard', 'Owner view'])
    fireEvent.click(screen.getByRole('button', { name: 'Owner view' }))
    expect(choose).toHaveBeenCalledWith('d1')
  })
})

describe('a card as a file', () => {
  it('writes its numbers as a table, guarding text a spreadsheet would run', () => {
    const series = (label: string, total: number, values: number[]) => ({ key: label, measure: 'orders.placed', label, format: 'count' as const, better: 'up' as const, total, compareTotal: total - 1, values, compareValues: values.map((v) => v - 1) })
    const time: WidgetResult = { kind: 'time', labels: ['2026-12-01', '2026-12-02'], from: '2026-12-01', to: '2026-12-02', series: [series('=Orders', 5, [2, 3])] }
    const words = { name: 'Name', value: 'Value', comparison: (n: string) => `${n} (comparison)` }
    expect(resultCsv(time, (s) => s.label, words)).toBe(",'=Orders,'=Orders (comparison)\r\n2026-12-01,2,1\r\n2026-12-02,3,2\r\n")
    const total: WidgetResult = { ...time, kind: 'total', labels: [], series: [series('Orders, paid', 5, [])] }
    expect(resultCsv(total, (s) => s.label, words)).toBe('Name,Value,Value (comparison)\r\n"Orders, paid",5,4\r\n')
    expect(fileName('Orders placed', '2026-12-01', '2026-12-07', 'csv')).toBe('Orders-placed-2026-12-01-2026-12-07.csv')
  })

  it('opens the list behind a card over the card’s own dates', () => {
    expect(withDates('/admin/orders', { from: '2026-12-01', to: '2026-12-07' })).toBe('/admin/orders?from=2026-12-01&to=2026-12-07')
    expect(withDates('/admin/orders?status=paid', { from: '2026-12-01', to: '2026-12-07' })).toBe('/admin/orders?status=paid&from=2026-12-01&to=2026-12-07')
    expect(withDates('/admin/orders?from=2026-11-01', { from: '2026-12-01', to: '2026-12-07' })).toBe('/admin/orders?from=2026-11-01')
    expect(withDates('/admin/orders', null)).toBe('/admin/orders')
  })

  it('downloads the table of a card with values, and says so when there is no picture to take', async () => {
    const files: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download)
    })
    URL.createObjectURL = vi.fn(() => 'blob:card')
    URL.revokeObjectURL = vi.fn()
    const error = vi.fn()
    render(<DownloadMenu cfg={BOARD.layout.widgets[0]} name="Orders placed" el={() => null} ctx={{ period: { from: '2026-12-01', to: '2026-12-07' } }} onError={error} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Table (CSV)' }))
    await waitFor(() => expect(files).toEqual(['Orders-placed-2026-12-01-2026-12-07.csv']))
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Picture (PNG)' }))
    await waitFor(() => expect(error).toHaveBeenCalled())
    cleanup()
    render(<Menu label="More" icon={null} items={[{ label: 'One', onClick: () => {} }]} />)
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy()
  })
})
