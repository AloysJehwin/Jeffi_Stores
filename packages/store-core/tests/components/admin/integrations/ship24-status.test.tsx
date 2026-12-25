import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

import Ship24Status from '@/components/admin/integrations/Ship24Status'

afterEach(() => {
  cleanup()
})

describe('Ship24Status', () => {
  it('says when automatic updates are on', () => {
    render(<Ship24Status tracking={{ state: 'on', reason: null }} />)
    expect(screen.getByText('ship24.status.on')).toBeTruthy()
  })

  it('says why they are off', () => {
    render(<Ship24Status tracking={{ state: 'not_connected', reason: null }} />)
    expect(screen.getByText('ship24.status.notConnected')).toBeTruthy()
    cleanup()
    render(<Ship24Status tracking={{ state: 'refused', reason: 'validation_error' }} />)
    expect(screen.getByText('ship24.status.refused')).toBeTruthy()
    cleanup()
    render(<Ship24Status tracking={{ state: 'failed', reason: 'quota_limit_reached' }} />)
    expect(screen.getByText('ship24.status.quota')).toBeTruthy()
  })
})
