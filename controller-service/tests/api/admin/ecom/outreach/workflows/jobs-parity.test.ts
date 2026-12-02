import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// A test job and a real job both go through the real createJob, so they refuse the same missing or invalid inputs.
const m = vi.hoisted(() => ({ getAgent: vi.fn(), state: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn() }))
vi.mock('@controller/lib/outreach/state', () => ({ transition: vi.fn(), InvalidTransitionError: class extends Error {} }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn(async () => false) }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: vi.fn(async () => ({ refs: {}, errors: [] })) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: m.getAgent }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: m.state }))

import { POST as REAL } from '@controller/app/api/(admin)/admin/ecom/outreach/agents/[id]/jobs/route'
import { POST as TEST } from '@controller/app/api/(admin)/admin/ecom/outreach/agents/[id]/jobs/test/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = { params: Promise.resolve({ id: ID }) }
const call = (fn: typeof REAL, inputs: Record<string, unknown>) => fn(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify({ inputs }) }), ctx)
const spec = (type: string, required: boolean, role: string | null = null) => ({ type, required, role, description: null, enum: null })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.state.mockResolvedValue({ test_numbers: ['+919876543210'] })
  m.getAgent.mockResolvedValue({
    archived: false,
    status: 'active',
    resolved: { versionId: 'v1', skill: { meta: { audience: 'lead', trigger: { dedupe: null }, inputs: { phone: spec('phone', true, 'contact'), shop: spec('text', true), amount: spec('money', false) } } } },
  })
})

describe('test job and real job validate alike', () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['a missing required input', { phone: '9876543210' }, 'shop is required'],
    ['an input that does not coerce', { phone: '9876543210', shop: 'Blue Door', amount: 'lots' }, 'amount: not an amount'],
  ]
  for (const [name, inputs, message] of cases) {
    it(`both refuse ${name} with the same error`, async () => {
      const real = await call(REAL, inputs)
      const realBody = await real.json()
      const test = await call(TEST, inputs)
      const testBody = await test.json()
      expect(real.status).toBe(200)
      expect(realBody.results[0].ok).toBe(false)
      expect(test.status).toBe(400)
      expect(testBody.errors).toEqual(realBody.results[0].errors)
      expect(testBody.errors).toEqual([message])
    })
  }
})
