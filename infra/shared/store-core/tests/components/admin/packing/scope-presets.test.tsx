import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

import ScopePresets from '@/components/admin/ScopePresets'
import { STAFF_PRESETS, presetScopes } from '@/lib/auth/scope-presets'

describe('ScopePresets', () => {
  afterEach(cleanup)

  it('applies the packer bundle', () => {
    const onApply = vi.fn()
    render(<ScopePresets onApply={onApply} />)
    fireEvent.click(screen.getByRole('button', { name: 'Packer' }))
    expect(onApply).toHaveBeenCalledWith(['packing:read', 'packing:write', 'orders:read', 'packing_slips:read', 'quick_scan:read'])
  })

  it('applies only the scopes the plan allows', () => {
    const onApply = vi.fn()
    render(<ScopePresets onApply={onApply} allowedKeys={['packing:read', 'orders:read']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Packer' }))
    expect(onApply).toHaveBeenCalledWith(['packing:read', 'orders:read'])
  })

  it('filters through presetScopes', () => {
    expect(presetScopes(STAFF_PRESETS[0], [])).toEqual([])
  })
})
