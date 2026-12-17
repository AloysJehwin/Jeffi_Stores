import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({
  aiChat: vi.fn(),
  aiChatStream: vi.fn(),
  activeTextProvider: vi.fn(async () => 'ollama'),
  chatPriceInr: async () => 0,
}))
vi.mock('@/lib/shared/rag', () => ({ findSimilar: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/tenancy/tenant-context')>()),
  resolveTenantId: vi.fn(async () => null),
}))
vi.mock('@/lib/admin-agent/tools', () => ({
  TOOLS: [{ name: 'search_products', description: 'd', mutating: false, inputSchema: { type: 'object', properties: {} }, handler: vi.fn() }],
  getTool: vi.fn(),
}))
vi.mock('@/lib/admin-agent/permissions', () => ({ toolAllowed: () => true, describeActorCapabilities: () => 'store caps' }))

import { runTurn, STORE_KIT } from '@/lib/admin-agent/turn'
import type { AgentKit } from '@/lib/admin-agent/kit'
import { aiChat } from '@/lib/shared/ai-client'
import { query, queryMany } from '@/lib/shared/db'

const base = { admin: { adminId: 'a1', role: 'super_admin', scopes: [] }, conversationId: 'c1', userMessage: 'hello', pageContext: null, cookieHeader: '' }

beforeEach(() => {
  vi.mocked(aiChat).mockReset().mockResolvedValue({ content: 'ok', provider: 'ollama', model: 'm' } as any)
  vi.mocked(query).mockReset().mockResolvedValue({ rows: [], rowCount: 1 } as any)
  vi.mocked(queryMany).mockReset().mockResolvedValue([])
})

describe('runTurn kit', () => {
  it('uses the store kit when none is passed: admin_agent feature and admin_agent_messages', async () => {
    await runTurn(base, null, undefined)
    expect(vi.mocked(aiChat).mock.calls[0][0]).toMatchObject({ feature: STORE_KIT.aiFeature })
    expect(STORE_KIT.aiFeature).toBe('admin_agent')
    expect(String(vi.mocked(queryMany).mock.calls[0][0])).toContain('admin_agent_messages')
    expect(String(vi.mocked(query).mock.calls.at(-1)![0])).toContain('admin_agent_messages')
  })

  it('uses a passed kit for tools, history and saving, and skips the store flows', async () => {
    const saveReply = vi.fn(async () => {})
    const kit: AgentKit = {
      id: 't',
      aiFeature: 'other_feature',
      storeFlows: false,
      tools: [{ name: 'only_tool', description: 'd', mutating: false, inputSchema: { type: 'object', properties: {} }, handler: vi.fn() }],
      getTool: () => null,
      toolAllowed: name => name === 'only_tool',
      describeCapabilities: () => 'kit caps',
      coreTools: new Set(['only_tool']),
      toolGroups: [],
      claudePrompt: async () => 'kit prompt',
      plainPrompt: async () => 'kit prompt',
      loadHistory: vi.fn(async () => []),
      saveReply,
    }
    await runTurn({ ...base, kit, userMessage: 'prepare a quotation for a@b.co\n1. bolt 2 nos\n2. nut 3 nos' }, null, undefined)
    const req = vi.mocked(aiChat).mock.calls[0][0] as any
    expect(req.feature).toBe('other_feature')
    expect(req.tools.map((t: any) => t.function.name)).toEqual(['only_tool'])
    expect(req.messages[0].content).toContain('kit prompt')
    expect(kit.loadHistory).toHaveBeenCalledWith('c1', expect.any(Number))
    expect(saveReply).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1' }), 'c1', expect.objectContaining({ content: 'ok' }))
    expect(queryMany).not.toHaveBeenCalled()
  })
})
