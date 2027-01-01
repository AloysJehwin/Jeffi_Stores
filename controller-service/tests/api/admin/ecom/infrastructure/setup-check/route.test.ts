import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const access = vi.hoisted(() => ({ requireInfrastructure: vi.fn() }))
vi.mock('@controller/lib/infrastructure/access', () => access)
const check = vi.hoisted(() => ({ runSetupChecks: vi.fn() }))
vi.mock('@controller/lib/provisioning/setup-check', () => check)

import { POST } from '@controller/app/api/(admin)/admin/ecom/infrastructure/setup-check/route'

const call = () => POST(new NextRequest('http://localhost/api/admin/ecom/infrastructure/setup-check', { method: 'POST' }))

beforeEach(() => {
  vi.clearAllMocks()
  access.requireInfrastructure.mockResolvedValue({ id: 'm-1', email: null })
  check.runSetupChecks.mockResolvedValue([{ id: 'dns', ok: true, detail: '' }])
})

describe('POST /api/admin/ecom/infrastructure/setup-check', () => {
  it('asks nothing for someone who may not act here', async () => {
    access.requireInfrastructure.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await call()).status).toBe(403)
    expect(check.runSetupChecks).not.toHaveBeenCalled()
  })

  it('answers with every check', async () => {
    expect(await (await call()).json()).toEqual({ checks: [{ id: 'dns', ok: true, detail: '' }] })
    expect(access.requireInfrastructure).toHaveBeenCalledWith(expect.anything(), 'write')
  })
})
