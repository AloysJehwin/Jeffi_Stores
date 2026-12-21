import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ActionUpdateBubble from '@/components/admin/agent/ActionUpdateBubble'
import { encodeActionUpdate } from '@/lib/admin-agent/action-update'

describe('ActionUpdateBubble', () => {
  it('shows each decided action with its outcome', () => {
    const text = encodeActionUpdate([
      { id: 'a1', kind: 'call_admin_api', summary: 'Add a pack of 120', decision: 'approve', ok: true, result: 'HTTP 201 {"id":"u1"}' },
      { id: 'a2', kind: 'call_admin_api', summary: 'Delete the old pack', decision: 'approve', ok: false, result: 'Upstream returned 422' },
      { id: 'a3', kind: 'update_product', summary: 'Rename the product', decision: 'reject', ok: true },
    ])
    render(<ActionUpdateBubble text={text} />)
    expect(screen.getByText('Action update')).toBeInTheDocument()
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Rejected')).toBeInTheDocument()
    expect(screen.getByText('HTTP 201 {"id":"u1"}')).toBeInTheDocument()
    expect(screen.getByText(/Rename the product/)).toBeInTheDocument()
  })
})
