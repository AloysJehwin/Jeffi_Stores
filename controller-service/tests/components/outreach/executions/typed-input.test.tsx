import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.filter(o => o.value !== '').map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import TypedInput from '@controller/components/outreach/executions/TypedInput'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

afterEach(cleanup)

const show = (input: WorkflowInput, value: unknown = '') => {
  const onChange = vi.fn()
  render(<TypedInput input={input} value={value} onChange={onChange} />)
  return onChange
}

describe('TypedInput', () => {
  it('text, email and url are text boxes of the right kind; the label falls back to the humanised name', () => {
    show({ name: 'business_name', type: 'text' })
    expect((screen.getByLabelText('Business name') as HTMLInputElement).type).toBe('text')
    cleanup()
    show({ name: 'mail', type: 'email' })
    expect((screen.getByLabelText('Mail') as HTMLInputElement).type).toBe('email')
    cleanup()
    show({ name: 'site', type: 'url' })
    expect((screen.getByLabelText('Site') as HTMLInputElement).type).toBe('url')
  })

  it('emits what is typed as a string', () => {
    const onChange = show({ name: 'city', type: 'text' })
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Madurai' } })
    expect(onChange).toHaveBeenCalledWith('Madurai')
  })

  it('phone is a tel box with the example as placeholder', () => {
    show({ name: 'phone', type: 'phone', example: '+919000000012' })
    const el = screen.getByLabelText('Phone') as HTMLInputElement
    expect(el.type).toBe('tel')
    expect(el.placeholder).toBe('+919000000012')
  })

  it('long text and json are text areas', () => {
    show({ name: 'notes', type: 'long_text' })
    expect(screen.getByLabelText('Notes').tagName).toBe('TEXTAREA')
    cleanup()
    const onChange = show({ name: 'extra', type: 'json' }, { a: 1 })
    const el = screen.getByLabelText('Extra') as HTMLTextAreaElement
    expect(el.tagName).toBe('TEXTAREA')
    expect(JSON.parse(el.value)).toEqual({ a: 1 })
    fireEvent.change(el, { target: { value: '{"b":2}' } })
    expect(onChange).toHaveBeenCalledWith('{"b":2}')
  })

  it('number emits a number, and an empty box emits an empty string', () => {
    const onChange = show({ name: 'google_rating', type: 'number' })
    const el = screen.getByLabelText('Google rating') as HTMLInputElement
    expect(el.type).toBe('number')
    fireEvent.change(el, { target: { value: '4.6' } })
    expect(onChange).toHaveBeenLastCalledWith(4.6)
    expect(typeof onChange.mock.calls[0][0]).toBe('number')
  })

  it('number: clearing the box emits an empty string', () => {
    const onChange = show({ name: 'google_rating', type: 'number' }, 4.6)
    fireEvent.change(screen.getByLabelText('Google rating'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith('')
  })

  it('select lists the options and emits the chosen one', () => {
    const onChange = show({ name: 'source', type: 'select', options: ['google_maps', 'referral'] })
    const el = screen.getByLabelText('Source') as HTMLSelectElement
    expect([...el.options].map(o => o.value)).toEqual(['', 'google_maps', 'referral'])
    fireEvent.change(el, { target: { value: 'referral' } })
    expect(onChange).toHaveBeenCalledWith('referral')
  })

  it('boolean is a switch that emits a boolean', () => {
    const onChange = show({ name: 'vip', type: 'boolean' }, false)
    const sw = screen.getByRole('switch', { name: 'Vip' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith(true)
    expect(typeof onChange.mock.calls[0][0]).toBe('boolean')
  })

  it('date is a date picker showing the stored day', () => {
    show({ name: 'since', type: 'date' }, '2026-12-04')
    expect(screen.getByLabelText('Since').textContent).toContain('04 Dec 2026')
  })

  it('marks a required input, and shows the description and the error', () => {
    render(<TypedInput input={{ name: 'phone', type: 'phone', required: true, description: 'Who we call' }} value="" onChange={() => {}} error="not a valid Indian mobile number" />)
    expect(screen.getByText('*')).toBeTruthy()
    expect(screen.getByText('Who we call')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('not a valid Indian mobile number')
  })

  it('compact hides the visible description but keeps the accessible name', () => {
    render(<TypedInput compact input={{ name: 'phone', type: 'phone', description: 'Who we call' }} value="" onChange={() => {}} />)
    expect(screen.queryByText('Who we call')).toBeNull()
    expect(screen.getByLabelText('Phone')).toBeTruthy()
  })
})
