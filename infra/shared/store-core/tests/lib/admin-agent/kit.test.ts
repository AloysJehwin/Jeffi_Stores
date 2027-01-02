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
vi.mock('@/lib/admin-agent/permissions', () => ({ toolAllowed: () => true, toolArea: () => 'other', describeActorCapabilities: () => 'store caps' }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { runTurn, STORE_KIT } from '@/lib/admin-agent/turn'
import type { AgentKit, ClaudePrompt } from '@/lib/admin-agent/kit'
import { toolNotes } from '@/lib/admin-agent/store-prompt'
import { aiChat } from '@/lib/shared/ai-client'
import { query, queryMany } from '@/lib/shared/db'
import { INDIA_REGION } from '@jeffi/i18n'
import { getStoreRegion } from '@/lib/region/store-region-server'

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

describe('store prompts', () => {
  const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple' as const, fyStartMonth: 1, isIndia: false }

  it("keep India's words and name a German store's country, zone and currency", async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce(INDIA_REGION)
    const india = (await STORE_KIT.claudePrompt()) as ClaudePrompt
    expect(india.own).toContain(', an Indian e-commerce store. Today')
    expect(india.own).toContain('(Asia/Kolkata). Currency is INR.')
    expect(toolNotes({ isIndia: true } as any).match_quotation_items).toContain('(MRP with the catalog discount, GST-inclusive per piece)')
    vi.mocked(getStoreRegion).mockResolvedValueOnce(GERMANY)
    const germany = (await STORE_KIT.claudePrompt()) as ClaudePrompt
    expect(germany.own).toContain(', an e-commerce store in Germany. Today')
    expect(germany.own).toContain('(Europe/Berlin). Currency is EUR.')
    expect(germany.own + germany.shared + Object.values(toolNotes({ isIndia: false } as any)).join()).not.toMatch(/MRP|GST/)
    // The same words for every store, so they share its cache.
    expect(germany.shared).toBe(india.shared)
  })

  it('give the plain prompt the store currency and zone', async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce(INDIA_REGION)
    const india = await STORE_KIT.plainPrompt('hi')
    expect(india).toContain('Numbers must be raw (no ₹, no commas). price:1234 not "₹1,234".')
    expect(india).toContain('Currency: INR (₹). Dates: Asia/Kolkata.')
    vi.mocked(getStoreRegion).mockResolvedValueOnce(GERMANY)
    expect(await STORE_KIT.plainPrompt('hi')).toContain('Currency: EUR (€). Dates: Europe/Berlin.')
  })
})
