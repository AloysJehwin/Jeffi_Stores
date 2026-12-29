import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { Highlight, Keys, formatCombo, isEditable } from '@/components/admin/search/parts'

describe('search parts', () => {
  it('formats key combos per platform', () => {
    expect(formatCombo('mod+shift+p', true)).toEqual(['⌘', '⇧', 'P'])
    expect(formatCombo('mod+alt+k', false)).toEqual(['Ctrl', 'Alt', 'K'])
  })

  it('knows which targets take typing', () => {
    expect(isEditable(document.createElement('input'))).toBe(true)
    expect(isEditable(document.createElement('select'))).toBe(true)
    expect(isEditable(document.createElement('div'))).toBe(false)
    expect(isEditable(null)).toBe(false)
  })

  it('renders a kbd per key, dark or light', () => {
    const { container, rerender } = render(<Keys keys={['⌘', 'K']} />)
    expect(container.querySelectorAll('kbd')).toHaveLength(2)
    expect(container.querySelector('kbd')?.className).toContain('border-border-default')
    rerender(<Keys keys={['Esc']} dark />)
    expect(container.querySelector('kbd')?.className).toContain('bg-white/10')
  })

  it('underlines the matched characters', () => {
    const { container } = render(<Highlight text="Orders" indices={[0, 1]} />)
    expect(container.querySelector('mark')?.textContent).toBe('Or')
    expect(container.textContent).toBe('Orders')
    expect(render(<Highlight text="Plain" indices={[]} />).container.textContent).toBe('Plain')
  })
})
