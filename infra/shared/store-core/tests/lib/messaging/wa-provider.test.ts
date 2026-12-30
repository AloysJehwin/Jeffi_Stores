import { describe, it, expect, vi } from 'vitest'

const policy = vi.hoisted(() => ({ name: 'twilio' as string }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn(async () => ({ name: policy.name })) }))

import { approvedOnProvider, activeWhatsAppProvider } from '@/lib/messaging/wa-provider'

describe('approvedOnProvider', () => {
  const t = { provider_ref: 'HX1', approval_status: 'approved', aws_ref: null, aws_approval_status: 'unsubmitted' }
  it('counts only the approval of the provider asked about', () => {
    expect(approvedOnProvider(t, 'twilio')).toBe(true)
    expect(approvedOnProvider(t, 'aws')).toBe(false)
    expect(approvedOnProvider({ ...t, aws_ref: 'aws:s:en', aws_approval_status: 'approved' }, 'aws')).toBe(true)
  })
  it('needs the live ref as well as the status', () => {
    expect(approvedOnProvider({ ...t, provider_ref: null }, 'twilio')).toBe(false)
    expect(approvedOnProvider(null, 'aws')).toBe(false)
  })
})

describe('activeWhatsAppProvider', () => {
  it('follows the provider that sends, Twilio by default', async () => {
    policy.name = 'aws'
    expect(await activeWhatsAppProvider()).toBe('aws')
    policy.name = 'twilio'
    expect(await activeWhatsAppProvider()).toBe('twilio')
  })
})
