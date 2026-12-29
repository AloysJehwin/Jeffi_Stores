import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RunLine, useBulkRun, type BulkRun, type PartsOutcome } from '@/components/admin/kit/bulk-run'
import { ToastProvider } from '@/contexts/ToastContext'

let run: BulkRun
function Harness() {
  run = useBulkRun()
  return <RunLine run={run} />
}

/** A part that waits until `next()` lets it through. */
function gate() {
  const waiting: (() => void)[] = []
  return {
    work: vi.fn((_: number[]) => new Promise<boolean>(r => waiting.push(() => r(true)))),
    next: async () => act(async () => waiting.shift()?.()),
  }
}

describe('a run on many rows', () => {
  it('shows nothing before it starts, then how far it has come, part by part', async () => {
    const { container } = render(<Harness />)
    expect(container).toBeEmptyDOMElement()
    act(() => run.begin('Sending to Amazon…'))
    // The server is still working out what it is about: no count, no Stop.
    expect(screen.getByRole('status')).toHaveTextContent('Sending to Amazon…')
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')

    const g = gate()
    let out: Promise<PartsOutcome> = Promise.resolve({ done: 0, stopped: false, failed: false })
    act(() => {
      out = run.parts([1, 2, 3, 4, 5], 2, g.work)
    })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sending to Amazon…0 of 5'))
    expect(screen.getByText('Keep this page open until it is done.')).toBeInTheDocument()
    await g.next()
    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2'))
    expect(screen.getByRole('status')).toHaveTextContent('2 of 5')
    await g.next()
    await g.next()
    await expect(out).resolves.toEqual({ done: 5, stopped: false, failed: false })
    expect(g.work.mock.calls.map(([part]) => part)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('stops after the part in flight when its page is left, says how far it came, and holds a new run until then', async () => {
    let other: BulkRun | undefined
    function Other() {
      other = useBulkRun()
      return <RunLine run={other} />
    }
    const page = (open: boolean) => (
      <ToastProvider>
        {open && <Harness />}
        <Other />
      </ToastProvider>
    )
    const { rerender } = render(page(true))
    act(() => run.begin('Sending to Amazon…', 5))
    const g = gate()
    let out: Promise<PartsOutcome> = Promise.resolve({ done: 0, stopped: false, failed: false })
    act(() => {
      out = run.parts([1, 2, 3, 4, 5], 1, g.work)
    })
    await g.next()
    expect(g.work).toHaveBeenCalledTimes(2)
    rerender(page(false))
    expect(other!.running).toBe(true)
    expect(screen.getByText('The last run stops after the part it is sending.')).toBeInTheDocument()
    await g.next()
    await expect(out).resolves.toEqual({ done: 2, stopped: true, failed: false })
    expect(g.work).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Sending to Amazon: stopped after 2 of 5, because the page was left.')).toBeInTheDocument()
    await waitFor(() => expect(other!.running).toBe(false))
  })

  it('stops after the part that runs', async () => {
    render(<Harness />)
    act(() => run.begin('Taking products off'))
    const g = gate()
    let out: Promise<PartsOutcome> = Promise.resolve({ done: 0, stopped: false, failed: false })
    act(() => {
      out = run.parts([1, 2, 3, 4], 2, g.work)
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))
    expect(screen.getByRole('button', { name: 'Stopping…' })).toBeDisabled()
    await g.next()
    await expect(out).resolves.toEqual({ done: 2, stopped: true, failed: false })
    expect(g.work).toHaveBeenCalledTimes(1)
  })

  it('ends where a part fails', async () => {
    render(<Harness />)
    act(() => run.begin('Removing'))
    const work = vi.fn(async (part: number[]) => part[0] < 3)
    let out: PartsOutcome | undefined
    await act(async () => {
      out = await run.parts([1, 2, 3, 4, 5], 2, work)
    })
    expect(out).toEqual({ done: 2, stopped: false, failed: true })
    expect(work).toHaveBeenCalledTimes(2)
  })

  it('leaves a line with what came of it, its problems and a button, until it is closed', async () => {
    render(<Harness />)
    const onClick = vi.fn()
    act(() => run.begin('Sending'))
    act(() =>
      run.finish({
        tone: 'warning',
        lines: ['48 listings sent to Amazon.', "5 listings couldn't be sent."],
        problems: ['A', 'B', 'C', 'D'].map(sku => ({ label: sku, reason: 'No HSN code' })),
        problemCount: 5,
        action: { label: 'Send now', onClick },
      })
    )
    const line = screen.getByRole('status')
    expect(line).toHaveTextContent("48 listings sent to Amazon.5 listings couldn't be sent.")
    expect(line).toHaveTextContent('C: No HSN code')
    // Three are listed, the rest counted.
    expect(line).not.toHaveTextContent('D: No HSN code')
    expect(line).toHaveTextContent('and 2 more')
    expect(screen.queryByRole('progressbar')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    expect(onClick).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('on a phone shows the first line and one row of buttons; the rest opens in place', () => {
    render(<Harness />)
    act(() => run.begin('Sending'))
    act(() =>
      run.finish({
        tone: 'warning',
        lines: ['48 listings sent.', "2 couldn't be sent."],
        problems: [{ label: 'A', reason: 'No HSN code' }, { label: 'B', reason: 'No price' }],
        action: { label: 'Send now', onClick: () => {} },
      })
    )
    const toggle = screen.getByRole('button', { name: '+3 more' })
    expect(toggle.className).toContain('md:hidden')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('48 listings sent.').className).not.toContain('max-md:hidden')
    expect(screen.getByText("2 couldn't be sent.").className).toContain('max-md:hidden')
    expect(screen.getByText('A').closest('ul')!.className).toContain('max-md:hidden')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText("2 couldn't be sent.").className).not.toContain('max-md:hidden')
    expect(screen.getByText('A').closest('ul')!.className).not.toContain('max-md:hidden')
    act(() => run.finish({ tone: 'success', lines: ['Done.'] }))
    expect(screen.queryByRole('button', { name: /more|Show less/ })).toBeNull()
  })

  it('starts afresh: a new run forgets the stop of the last one', async () => {
    render(<Harness />)
    act(() => run.begin('One'))
    act(() => run.stop())
    act(() => run.begin('Two'))
    const work = vi.fn(async () => true)
    let out: PartsOutcome | undefined
    await act(async () => {
      out = await run.parts([1, 2, 3], 2, work)
    })
    expect(out).toEqual({ done: 3, stopped: false, failed: false })
    expect(run.running).toBe(true)
    act(() => run.finish({ tone: 'success', lines: ['Done.'] }))
    expect(run.running).toBe(false)
  })
})
