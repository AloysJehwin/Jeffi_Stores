import { it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ToastProvider, useToast } from '@/contexts/ToastContext'

function Both() {
  const { showToast } = useToast()
  return (
    <button
      onClick={() => {
        showToast('The order could not be saved', 'error', { sub: 'Its second line makes this one taller' })
        showToast('Copied', 'success')
      }}
    >
      Go
    </button>
  )
}

it('stacks its messages in one column, so a tall one never lies over the next', () => {
  render(<ToastProvider><Both /></ToastProvider>)
  expect(document.querySelector('[data-toast]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Go' }))
  const stacks = document.querySelectorAll('[data-toast]')
  expect(stacks).toHaveLength(1)
  expect([...stacks[0].children].map(el => el.getAttribute('role'))).toEqual(['alert', 'status'])
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
  expect(stacks[0].textContent).toBe('Copied')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(document.querySelector('[data-toast]')).toBeNull()
})
