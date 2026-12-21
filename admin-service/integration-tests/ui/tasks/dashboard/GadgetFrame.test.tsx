import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import { Gadget, GadgetEmpty, IssueRow } from '@admin/app/(admin)/admin/tasks/_components/dashboard/GadgetFrame'

const card = { id: 'i1', key: 'OPS-7', type: 'bug', title: 'Checkout button missing', priority: 'high' } as any

describe('GadgetFrame', () => {
  it('shows a skeleton while loading, then its content', () => {
    const { rerender } = render(
      <Gadget title="Workload" loading>
        <p>Body</p>
      </Gadget>,
    )
    expect(screen.getByRole('heading', { name: 'Workload' })).toBeInTheDocument()
    expect(screen.getByTestId('gadget-loading')).toBeInTheDocument()
    expect(screen.queryByText('Body')).toBeNull()
    rerender(
      <Gadget title="Workload">
        <GadgetEmpty>Nothing here</GadgetEmpty>
      </Gadget>,
    )
    expect(screen.queryByTestId('gadget-loading')).toBeNull()
    expect(screen.getByText('Nothing here')).toBeInTheDocument()
  })

  it('opens the issue from its key or its title', () => {
    const onOpen = vi.fn()
    render(
      <ul>
        <IssueRow card={card} onOpen={onOpen} note={<span>Today</span>} />
      </ul>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'OPS-7' }))
    fireEvent.click(screen.getByRole('button', { name: 'Checkout button missing' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(onOpen).toHaveBeenCalledWith('OPS-7')
    expect(screen.getByText('Today')).toBeInTheDocument()
  })
})
