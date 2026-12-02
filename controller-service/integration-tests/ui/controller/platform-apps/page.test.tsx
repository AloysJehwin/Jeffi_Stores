import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ controllerPageArea: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/page', () => m)
vi.mock('@/components/admin/setup/guide-parts', () => ({ PlatformApps: () => <div data-testid="platform-apps" /> }))

import PlatformAppsPage from '@controller/app/(controller)/controller/platform-apps/page'

beforeEach(() => {
  m.controllerPageArea.mockResolvedValue({ email: 'owner@x.test' })
})

describe('PlatformAppsPage', () => {
  it('checks the providers area and renders the header and the platform apps', async () => {
    render(await PlatformAppsPage())
    expect(m.controllerPageArea).toHaveBeenCalledWith('providers')
    expect(screen.getByRole('heading', { name: 'Platform apps' })).toBeInTheDocument()
    expect(screen.getByTestId('platform-apps')).toBeInTheDocument()
  })

  it('does not render when the area check rejects', async () => {
    m.controllerPageArea.mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(PlatformAppsPage()).rejects.toThrow('NEXT_REDIRECT')
  })
})
