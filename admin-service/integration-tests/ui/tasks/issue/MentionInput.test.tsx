import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import MentionInput from '@admin/app/(admin)/admin/tasks/_components/issue/MentionInput'
import { CommentBody } from '@admin/app/(admin)/admin/tasks/_components/issue/CommentsTab'

const ASHA = { id: '0b6f1c2e-1111-4222-8333-944455556666', name: 'Asha' }
const RAVI = { id: '1c7f2d3e-1111-4222-8333-944455556666', name: 'Ravi' }

function Box({ onSubmit = vi.fn() }: { onSubmit?: () => void }) {
  const [value, setValue] = useState('')
  return (
    <>
      <MentionInput value={value} onChange={setValue} people={[ASHA, RAVI]} label="Add a comment" onSubmit={onSubmit} />
      <output>{value}</output>
    </>
  )
}

describe('MentionInput', () => {
  it('opens the people list after @ and inserts the picked person as a token', () => {
    render(<Box />)
    const box = screen.getByRole('combobox', { name: 'Add a comment' })
    fireEvent.change(box, { target: { value: 'Hi @as', selectionStart: 6 } })
    const list = screen.getByRole('listbox', { name: 'People to mention' })
    expect(list).toHaveTextContent('Asha')
    expect(list).not.toHaveTextContent('Ravi')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByRole('status')).toHaveTextContent(`Hi @[Asha](${ASHA.id})`)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('sends with Ctrl + Enter when no list is open', () => {
    const onSubmit = vi.fn()
    render(<Box onSubmit={onSubmit} />)
    const box = screen.getByRole('combobox')
    fireEvent.change(box, { target: { value: 'Done', selectionStart: 4 } })
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalled()
  })
})

describe('CommentBody', () => {
  it('shows mentions by name', () => {
    render(<CommentBody body={`Thanks @[Asha](${ASHA.id})!`} />)
    expect(screen.getByText('@Asha')).toBeInTheDocument()
    expect(screen.queryByText(new RegExp(ASHA.id))).not.toBeInTheDocument()
  })
})
