import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import PermissionsDialog from '@controller/app/(controller)/controller/team/PermissionsDialog'
import { ROLE_SCOPES, type ControllerScope } from '@/lib/controller-auth/roles'

const onSave = vi.fn()
const onClose = vi.fn()

const view = (m: any, me: any = { role: 'administrator' }, busy = false) =>
  render(<PermissionsDialog m={{ email: 'dev@jeffi.test', ...m }} me={me} busy={busy} onClose={onClose} onSave={onSave} />)
const box = (s: string) => screen.getByTestId(`scope-${s}`) as HTMLInputElement
const save = () => screen.getByRole('button', { name: 'Save permissions' })

beforeEach(() => vi.clearAllMocks())

describe('PermissionsDialog', () => {
  it('shows the member and starts from their role’s preset', () => {
    view({ role: 'developer', scopes: null })
    expect(screen.getByText('dev@jeffi.test · Developer role')).toBeInTheDocument()
    expect(screen.getByText('Starts from the Developer role.')).toBeInTheDocument()
    for (const s of ROLE_SCOPES.developer) expect(box(s).checked).toBe(true)
    expect(box('billing:read').checked).toBe(false)
    expect(screen.queryByTestId('custom-badge')).toBeNull()
    expect(save()).toBeDisabled()
  })

  it('starts from the role’s edited preset', () => {
    view({ role: 'developer', scopes: null, preset: ['overview:read', 'billing:read'] })
    expect(box('billing:read').checked).toBe(true)
    expect(box('infrastructure:read').checked).toBe(false)
    expect(screen.queryByTestId('custom-badge')).toBeNull()
    fireEvent.click(box('infrastructure:read'))
    expect(screen.getByTestId('custom-badge')).toBeInTheDocument()
  })

  it('starts from the member’s own scopes when they have them', () => {
    view({ role: 'viewer', scopes: ['pricing:read', 'pricing:write'] })
    expect(box('pricing:write').checked).toBe(true)
    expect(box('overview:read').checked).toBe(false)
    expect(screen.getByTestId('custom-badge')).toBeInTheDocument()
  })

  it('write implies read, and clearing read clears write', () => {
    view({ role: 'viewer', scopes: null })
    fireEvent.click(box('numbers:write'))
    expect(box('numbers:read').checked).toBe(true)
    expect(box('numbers:write').checked).toBe(true)
    fireEvent.click(box('numbers:read'))
    expect(box('numbers:write').checked).toBe(false)
  })

  it('marks a changed area and saves the custom set', () => {
    view({ role: 'viewer', scopes: null })
    fireEvent.click(box('billing:read'))
    expect(screen.getByTestId('custom-badge')).toBeInTheDocument()
    expect(within(box('billing:read').closest('tr') as HTMLElement).getByText('(changed)')).toBeInTheDocument()
    fireEvent.click(save())
    const saved = onSave.mock.calls[0][0] as ControllerScope[]
    expect(saved).not.toContain('billing:read')
    expect(saved).toContain('overview:read')
  })

  it('saves null (the role’s preset) when the boxes are put back to it', () => {
    view({ role: 'viewer', scopes: ['overview:read'] })
    for (const s of ROLE_SCOPES.viewer) if (!box(s).checked) fireEvent.click(box(s))
    fireEvent.click(save())
    expect(onSave).toHaveBeenCalledWith(null)
  })

  it('resets to the role only when the member has a custom set', () => {
    const { unmount } = view({ role: 'viewer', scopes: null })
    expect(screen.getByRole('button', { name: 'Reset to role' })).toBeDisabled()
    unmount()
    view({ role: 'viewer', scopes: ['overview:read'] })
    fireEvent.click(screen.getByRole('button', { name: 'Reset to role' }))
    expect(onSave).toHaveBeenCalledWith(null)
  })

  it('disables the boxes the editor does not hold themselves', () => {
    view({ role: 'viewer', scopes: null }, { role: 'manager', scopes: null })
    expect(box('billing:write').disabled).toBe(false)
    expect(box('access:approve').disabled).toBe(true)
    view({ role: 'viewer', scopes: null }, { role: 'finance', scopes: null })
    expect(screen.getAllByTestId('scope-team:write').some(b => (b as HTMLInputElement).disabled)).toBe(true)
  })

  it('disables everything while saving and cancels with Cancel', () => {
    view({ role: 'viewer', scopes: ['pricing:read'] }, { role: 'administrator' }, true)
    expect(box('billing:read').disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Reset to role' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})
