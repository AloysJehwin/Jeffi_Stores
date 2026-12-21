import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { InlineText, InlineTextArea } from '@admin/app/(admin)/admin/tasks/_components/issue/InlineEdit'

describe('InlineText', () => {
  it('shows text to readers and saves a trimmed change once on Enter', () => {
    const onSave = vi.fn()
    const { rerender } = render(<InlineText value="Ship it" label="Title" canEdit={false} onSave={onSave} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('Ship it')).toBeInTheDocument()
    rerender(<InlineText value="Ship it" label="Title" canEdit onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Title' }))
    const field = screen.getByRole('textbox', { name: 'Title' })
    fireEvent.change(field, { target: { value: '  Ship it today ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith('Ship it today')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('Escape cancels, an unchanged value saves nothing, and validation blocks a bad draft', () => {
    const onSave = vi.fn()
    render(<InlineText value="5" label="Points" canEdit onSave={onSave} validate={d => (/^\d*$/.test(d) ? null : 'Numbers only')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Points' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(screen.getByText('Numbers only')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Points' }))
    fireEvent.blur(screen.getByRole('textbox'))
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('InlineTextArea', () => {
  it('edits several lines and saves with the Save button', () => {
    const onSave = vi.fn()
    render(<InlineTextArea value="" label="Description" canEdit onSave={onSave} placeholder="Add a description…" />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Description' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Line one\nLine two ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith('Line one\nLine two')
  })

  it('shows None to a reader when empty', () => {
    render(<InlineTextArea value="" label="Description" canEdit={false} onSave={vi.fn()} />)
    expect(screen.getByText('None')).toBeInTheDocument()
  })
})
