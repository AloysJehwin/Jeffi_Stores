import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AiButton, Chip, Field, LimitedInput, TextList, num } from '@/components/admin/google-ads/fields'

afterEach(cleanup)

describe('google-ads fields', () => {
  it('labels a field and counts an ad text against its limit', () => {
    const onChange = vi.fn()
    render(
      <Field label="Path">
        <LimitedInput value="much too long for a path" max={15} onChange={onChange} ariaLabel="Path 1" />
      </Field>
    )
    const input = screen.getByLabelText('Path 1')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(input, { target: { value: 'short' } })
    expect(onChange).toHaveBeenCalledWith('short')
  })

  it('edits, adds and removes list items up to the cap', () => {
    const onChange = vi.fn()
    const { rerender } = render(<TextList label="Headlines" items={['One', 'Two']} onChange={onChange} max={30} min={3} maxItems={3} />)
    fireEvent.change(screen.getByLabelText('Headlines 2'), { target: { value: 'Second' } })
    expect(onChange).toHaveBeenLastCalledWith(['One', 'Second'])
    fireEvent.click(screen.getByRole('button', { name: 'Remove Headlines 1' }))
    expect(onChange).toHaveBeenLastCalledWith(['Two'])
    fireEvent.click(screen.getByRole('button', { name: /Add headlines/ }))
    expect(onChange).toHaveBeenLastCalledWith(['One', 'Two', ''])
    rerender(<TextList label="Headlines" items={['One', 'Two', 'Three']} onChange={onChange} max={30} maxItems={3} />)
    expect(screen.queryByRole('button', { name: /Add headlines/ })).toBeNull()
  })

  it('runs the AI action unless busy, and removes a chip', () => {
    const onClick = vi.fn()
    const { rerender } = render(<AiButton busy={false} onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Write with AI' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(<AiButton busy onClick={onClick} label="Suggest" />)
    expect((screen.getByRole('button', { name: 'Suggest' }) as HTMLButtonElement).disabled).toBe(true)
    const onRemove = vi.fn()
    render(<Chip label="store builder" onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove store builder' }))
    expect(onRemove).toHaveBeenCalled()
  })

  it('reads numbers with commas, blanks as null', () => {
    expect(num('1,250')).toBe(1250)
    expect(num(' ')).toBeNull()
    expect(num('abc')).toBeNull()
  })
})
