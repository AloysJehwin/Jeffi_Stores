import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import MoveMenu from '@admin/app/(admin)/admin/tasks/_components/board/MoveMenu'

const setup = () => {
  const top = vi.fn()
  const done = vi.fn()
  const outer = vi.fn()
  render(
    <div onClick={outer}>
      <MoveMenu
        label="Move OPS-1"
        groups={() => [
          { label: 'In this column', options: [{ key: 'top', label: 'Top of column', onSelect: top }, { key: 'bottom', label: 'Bottom of column', disabled: true, onSelect: vi.fn() }] },
          { label: 'Status', options: [{ key: 'todo', label: 'To do', current: true, disabled: true, onSelect: vi.fn() }, { key: 'done', label: 'Done', onSelect: done }] },
        ]}
      />
    </div>
  )
  return { top, done, outer }
}

describe('MoveMenu', () => {
  it('opens a menu of groups; picking an option runs it, closes, and does not reach the card', async () => {
    const { top, outer } = setup()
    const trigger = screen.getByRole('button', { name: 'Move OPS-1' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('group', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Bottom of column' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'To do' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Top of column' }))
    expect(top).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it('moves focus with the arrow keys over enabled items and closes on Escape', async () => {
    const { done } = setup()
    const trigger = screen.getByRole('button', { name: 'Move OPS-1' })
    fireEvent.click(trigger)
    const first = screen.getByRole('menuitem', { name: 'Top of column' })
    await waitFor(() => expect(first).toHaveFocus())
    const menu = screen.getByRole('menu')
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: 'Done' })).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'End' })
    fireEvent.click(document.activeElement as HTMLElement)
    expect(done).toHaveBeenCalledTimes(1)
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })
})
