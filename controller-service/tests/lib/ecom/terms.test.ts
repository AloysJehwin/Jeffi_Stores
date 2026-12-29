import { beforeEach, describe, expect, it, vi } from 'vitest'

const q = vi.hoisted(() => vi.fn())
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: q }) }))

import { needsTerms, saveTerms } from '@controller/lib/ecom/terms'
import { POLICY_VERSION } from '@/lib/legals/policies'

describe('the terms of a new ecom account', () => {
  beforeEach(() => vi.resetAllMocks())

  it('asks only when no account has the email', async () => {
    q.mockResolvedValueOnce({ rows: [] })
    expect(await needsTerms('New@acme.test', undefined)).toBe(true)
    expect(q.mock.calls[0][1]).toEqual(['New@acme.test'])
    q.mockResolvedValueOnce({ rows: [{}] })
    expect(await needsTerms('o@acme.test', false)).toBe(false)
  })

  it('a tick answers without a look; anything but true is no tick', async () => {
    expect(await needsTerms('new@acme.test', true)).toBe(false)
    expect(q).not.toHaveBeenCalled()
    q.mockResolvedValue({ rows: [] })
    for (const v of ['true', 1, {}, null]) expect(await needsTerms('new@acme.test', v)).toBe(true)
  })

  it('saves the version and the time once per version, and only for a tick', async () => {
    q.mockResolvedValue({ rows: [] })
    await saveTerms('o-1', undefined)
    expect(q).not.toHaveBeenCalled()
    await saveTerms('o-1', true)
    expect(q.mock.calls[0][0]).toMatch(/terms_accepted_version IS DISTINCT FROM \$2::varchar/)
    expect(q.mock.calls[0][1]).toEqual(['o-1', POLICY_VERSION])
  })

  it('a failed write is logged and stops nothing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    q.mockRejectedValueOnce(new Error('down'))
    await expect(saveTerms('o-1', true)).resolves.toBeUndefined()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
