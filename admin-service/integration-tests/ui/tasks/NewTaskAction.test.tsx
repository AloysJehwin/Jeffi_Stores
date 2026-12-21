import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const replace = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/tasks',
  useSearchParams: () => sp,
}))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useHasScope: () => canWrite }))

import NewTaskAction from '@admin/app/(admin)/admin/tasks/_components/NewTaskAction'

beforeEach(() => {
  replace.mockReset()
  canWrite = true
})

describe('NewTaskAction', () => {
  it('opens the create dialog on the current tab and closes an open issue', () => {
    sp = new URLSearchParams('tab=board&issue=OPS-2')
    render(<NewTaskAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
    expect(replace).toHaveBeenCalledWith('/admin/tasks?tab=board&create=1', { scroll: false })
  })

  it('is hidden without tasks:write', () => {
    canWrite = false
    const { container } = render(<NewTaskAction />)
    expect(container).toBeEmptyDOMElement()
  })
})
