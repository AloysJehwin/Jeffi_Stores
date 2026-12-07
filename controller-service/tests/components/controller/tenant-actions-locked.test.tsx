import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import TenantActions from '@controller/components/admin/ecom/TenantActions'

afterEach(cleanup)

const base = { tenantId: 't1', slug: 'platform', status: 'active', instanceState: 'running' }

describe('TenantActions', () => {
  it('offers Deprovision on an active store', () => {
    render(<TenantActions {...base} />)
    expect((screen.getByRole('button', { name: 'Deprovision' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByText('Deployed by the release pipeline')).toBeNull()
  })

  it('shows the same controls disabled, with the reason, when locked (Jeffi Stores)', () => {
    render(<TenantActions {...base} locked="Deployed by the release pipeline" />)
    expect((screen.getByRole('button', { name: 'Deprovision' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Deployed by the release pipeline')).toBeTruthy()
  })

  it('disables Provision and Retry too when locked', () => {
    render(<TenantActions {...base} status="provisioning" jobStatus="failed" jobStep="rds" locked="Deployed by the release pipeline" />)
    expect((screen.getByRole('button', { name: /Retry from rds/i }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Start fresh provision' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
