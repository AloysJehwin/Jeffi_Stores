import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@controller/lib/controller-agent/tools', () => ({
  CONTROLLER_TOOLS: [
    { name: 'platform_overview', scope: 'overview:read', mutating: false, description: '', inputSchema: { type: 'object', properties: {} }, handler: vi.fn() },
    { name: 'list_stores', scope: 'tenants:read', mutating: false, description: '', inputSchema: { type: 'object', properties: {} }, handler: vi.fn() },
    { name: 'spend_summary', scope: 'billing:read', mutating: false, description: '', inputSchema: { type: 'object', properties: {} }, handler: vi.fn() },
  ],
}))
vi.mock('@controller/lib/controller-agent/conversations', () => ({ loadHistory: vi.fn(), saveReply: vi.fn() }))

import { CONTROLLER_KIT, controllerToolAllowed, describeControllerCapabilities } from '@controller/lib/controller-agent/kit'

const actor = (scopes: string[], role = 'support') => ({ adminId: 'u1', role, scopes })

describe('controller kit', () => {
  it('allows a tool only when the member holds its scope', () => {
    const a = actor(['overview:read', 'tenants:read'])
    expect(controllerToolAllowed('platform_overview', a)).toBe(true)
    expect(controllerToolAllowed('list_stores', a)).toBe(true)
    expect(controllerToolAllowed('spend_summary', a)).toBe(false)
    expect(controllerToolAllowed('nope', a)).toBe(false)
  })

  it('treats write as read', () => {
    expect(controllerToolAllowed('spend_summary', actor(['billing:write']))).toBe(true)
  })

  it('offers only allowed tools through the kit and has no store flows', () => {
    const a = actor(['billing:read'])
    expect(CONTROLLER_KIT.tools.filter(t => CONTROLLER_KIT.toolAllowed(t.name, a)).map(t => t.name)).toEqual(['spend_summary'])
    expect(CONTROLLER_KIT.storeFlows).toBe(false)
    expect(CONTROLLER_KIT.getTool('list_stores')?.name).toBe('list_stores')
    expect(CONTROLLER_KIT.getTool('nope')).toBeNull()
  })

  it('describes what the member can and cannot look up', () => {
    const text = describeControllerCapabilities(actor(['overview:read']))
    expect(text).toContain('Support')
    expect(text).toMatch(/Can look up: Overview/)
    expect(text).toMatch(/No access to: .*Billing/)
  })

  it('writes the prompt in rupees and read-only terms', async () => {
    const p = await CONTROLLER_KIT.claudePrompt()
    expect(p).toContain('₹')
    expect(p).toMatch(/only read/i)
  })
})
