import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import DndTick, { useDndStanding } from '@controller/components/outreach/executions/DndTick'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DndTick', () => {
  it('under an unchecked number: the line and two ticks, one at a time; a listed number only its line; others nothing', () => {
    const onChange = vi.fn()
    const { rerender, container } = render(<DndTick standing="unknown" onChange={onChange} />)
    const box = screen.getByTestId('dnd-tick')
    expect(within(box).getByText('Not checked against the do-not-disturb list yet')).toBeTruthy()
    fireEvent.click(within(box).getByLabelText('The shop agreed to a call'))
    expect(onChange).toHaveBeenLastCalledWith('consent')
    rerender(<DndTick standing="unknown" evidence="consent" onChange={onChange} />)
    expect(screen.getByLabelText('The shop agreed to a call').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByLabelText('I checked this number').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByLabelText('The shop agreed to a call'))
    expect(onChange).toHaveBeenLastCalledWith(undefined)
    rerender(<DndTick standing="dnd" onChange={onChange} />)
    expect(screen.getByTestId('dnd-listed').textContent).toBe('On the do-not-disturb list: this number is not called')
    expect(container.querySelector('[role="switch"]')).toBeNull()
    for (const s of ['clear', 'test', undefined] as const) {
      rerender(<DndTick standing={s} onChange={onChange} />)
      expect(container.textContent).toBe('')
    }
  })

  it('looks the numbers up for the workflow, and stays silent when off or when the lookup fails', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const b = JSON.parse(String(init!.body))
      return { ok: b.workflowId === 'w1', json: async () => (b.workflowId === 'w1' ? { advertises: true, numbers: { '+919876543210': 'unknown' } } : { error: 'no' }) } as Response
    })
    vi.stubGlobal('fetch', fetch)
    const Probe = ({ wf, on }: { wf: string; on: boolean }) => <p data-testid="probe">{JSON.stringify(useDndStanding(wf, ['+919876543210'], on))}</p>
    const { rerender } = render(<Probe wf="w1" on={false} />)
    expect(screen.getByTestId('probe').textContent).toBe('null')
    rerender(<Probe wf="w1" on />)
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe(JSON.stringify({ workflowId: 'w1', advertises: true, numbers: { '+919876543210': 'unknown' } })))
    expect(fetch.mock.calls[0][0]).toBe('/api/admin/ecom/outreach/executions/dnd')
    rerender(<Probe wf="w2" on />)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('probe').textContent).toBe('null')
  })
})
