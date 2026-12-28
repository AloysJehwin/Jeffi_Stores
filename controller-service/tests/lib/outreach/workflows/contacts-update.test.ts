import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Contacts step's update: the website details go to addDetails, their years in business with them.
const h = vi.hoisted(() => ({ runTool: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes/apps-shared', async orig => ({ ...(await orig<object>()), runTool: (...a: unknown[]) => h.runTool(...a) }))

import { contacts } from '@controller/lib/outreach/workflows/nodes/contacts-app'

const ctx = (siteDetails: Record<string, unknown>) => ({ config: { operation: 'update', siteDetails }, run: { is_dry: false }, scope: {} }) as never

beforeEach(() => {
  h.runTool.mockReset()
  h.runTool.mockResolvedValue({ ok: true, data: { building: false } })
})

describe('contacts update', () => {
  it('passes the years in business on as a whole number, as the model or a typed field gives it', async () => {
    expect(await contacts.execute(ctx({ hours: '9 to 9', yearsRunning: '14' }))).toMatchObject({ kind: 'next', port: 'out' })
    expect(h.runTool).toHaveBeenLastCalledWith(expect.anything(), 'addDetails', { hours: '9 to 9', years_running: 14 }, 'whatsapp')
    await contacts.execute(ctx({ yearsRunning: 30 }))
    expect(h.runTool).toHaveBeenLastCalledWith(expect.anything(), 'addDetails', { years_running: 30 }, 'whatsapp')
  })

  it('a blank, zero or unreadable number is "not said"', async () => {
    for (const v of ['', 0, '0', 'many', 2.5, 400]) {
      h.runTool.mockClear()
      await contacts.execute(ctx({ hours: '9 to 9', yearsRunning: v }))
      expect(h.runTool, String(v)).toHaveBeenLastCalledWith(expect.anything(), 'addDetails', { hours: '9 to 9' }, 'whatsapp')
    }
    expect(await contacts.execute(ctx({ yearsRunning: 0 }))).toEqual({ kind: 'fail', error: 'nothing_to_update' })
  })
})
