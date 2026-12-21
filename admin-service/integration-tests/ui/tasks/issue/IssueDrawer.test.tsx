import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import IssueDrawer from '@admin/app/(admin)/admin/tasks/_components/issue/IssueDrawer'

describe('IssueDrawer', () => {
  it('is a labelled modal panel that closes on Escape, but not while a list is open', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <IssueDrawer open onClose={onClose} label="Issue OPS-1">
        <input aria-label="Pick" aria-expanded="true" />
        <p>Body</p>
      </IssueDrawer>
    )
    const dialog = screen.getByRole('dialog', { name: 'Issue OPS-1' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Body')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Pick' }), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByText('Body'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(
      <IssueDrawer open={false} onClose={onClose} label="Issue OPS-1">
        <p>Body</p>
      </IssueDrawer>
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
