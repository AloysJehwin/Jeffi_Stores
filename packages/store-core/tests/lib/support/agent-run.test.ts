import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  aiChat: vi.fn(),
  aiAllowed: vi.fn(),
  postMessage: vi.fn(async (input: any) => ({ id: 'm-out', ...input })),
  handOff: vi.fn(async () => null),
  botPayload: vi.fn(() => ({ type: 'text', text: 'menu reply' })),
  getStoreRegion: vi.fn(),
  session: { id: 's-1', status: 'open', handler: 'ai', user_id: null, channel: 'web', customer_lang: null as string | null, contact_name: null },
}))

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(async () => null) }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: h.aiChat }))
vi.mock('@/lib/shared/redis', () => ({
  getRedisClient: () => ({ set: async () => 'OK', get: async () => null, del: async () => 1 }),
}))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: h.aiAllowed }))
vi.mock('@/lib/catalog/brand', () => ({
  currentBrandNameAsync: async () => 'Halo',
  storeLocaleForPrompt: async () => ({ isIndia: true, country: 'India', currency: 'INR', sign: '₹', timeZone: 'Asia/Kolkata', english: 'Indian English' }),
}))
vi.mock('@/lib/shared/support-bot', () => ({ fetchUserOrders: async () => [], getBotPayload: h.botPayload }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: async () => h.session }))
vi.mock('@/lib/support/messages', () => ({
  listMessages: async () => [
    { message: { id: 'c1', sender: 'customer', text: 'Where is my order?', attachments: [], payloads: [] }, translations: {} },
  ],
  postMessage: h.postMessage,
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: h.getStoreRegion }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: async () => {} }))
vi.mock('@/lib/support/handoff', () => ({ handOffToHuman: h.handOff }))
vi.mock('@/lib/support/translate', () => ({ detectLang: () => 'en' }))
vi.mock('@/lib/support/agent/tools', () => ({ SUPPORT_TOOLS: [], runSupportTool: vi.fn() }))
vi.mock('@/lib/support/agent/actions', () => ({ attachActionsToMessage: vi.fn(), confirmCard: vi.fn(), createAction: vi.fn() }))

import { runSupportTurn } from '@/lib/support/agent/run'
import { runSupportTool } from '@/lib/support/agent/tools'
import { defaultsForCountry, INDIA_REGION, LOCALES, LOCALE_INFO } from '@jeffi/i18n'

beforeEach(() => {
  vi.clearAllMocks()
  h.aiAllowed.mockResolvedValue(true)
  h.getStoreRegion.mockResolvedValue(INDIA_REGION)
  h.session.customer_lang = null
})

describe('support assistant turn', () => {
  it('posts the model answer as the assistant', async () => {
    h.aiChat.mockResolvedValue({ content: 'It ships tomorrow.', provider: 'anthropic', model: 'm' })
    await runSupportTurn('s-1')
    expect(h.aiChat.mock.calls[0][0]).toMatchObject({ feature: 'support_agent', modelHint: 'agent' })
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'ai', text: 'It ships tomorrow.' }))
    expect(h.botPayload).not.toHaveBeenCalled()
    expect(h.handOff).not.toHaveBeenCalled()
  })

  it('when no model can answer: says so and hands over to a person, never the keyword bot', async () => {
    h.aiChat.mockRejectedValue(new Error('AI gateway HTTP 503: all text providers failed'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await runSupportTurn('s-1')
    expect(h.botPayload).not.toHaveBeenCalled()
    expect(h.postMessage).toHaveBeenCalledTimes(1)
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      sender: 'system', text: 'Our assistant is unavailable right now, so your message has gone to our team. A person will reply here.', lang: 'en',
    }))
    expect(h.handOff).toHaveBeenCalledWith('s-1', 'Assistant unavailable', expect.stringContaining('Where is my order?'))
  })

  it("says it in the chat's language and stores it with that language", async () => {
    h.session.customer_lang = 'ta'
    h.aiChat.mockRejectedValue(new Error('AI gateway HTTP 503'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await runSupportTurn('s-1')
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'system', text: expect.stringMatching(/^எங்கள் உதவியாளர்/), lang: 'ta' }))
  })

  it("is told to answer in the customer's language, any shop language, right to left ones too", async () => {
    h.aiChat.mockResolvedValue({ content: 'Ok.', provider: 'anthropic', model: 'm' })
    for (const l of LOCALES) {
      h.aiChat.mockClear()
      h.session.customer_lang = l
      await runSupportTurn('s-1')
      expect(h.aiChat.mock.calls[0][0].messages[0].content, l).toContain(`Reply in ${LOCALE_INFO[l].english}, the customer's language`)
    }
  })

  it("a plan without AI keeps the store's menu bot (no model involved)", async () => {
    h.aiAllowed.mockResolvedValue(false)
    await runSupportTurn('s-1')
    expect(h.aiChat).not.toHaveBeenCalled()
    expect(h.botPayload).toHaveBeenCalled()
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'bot', text: 'menu reply', lang: 'en' }))
  })

  it("the menu bot answers in the chat's language and stores it with that language", async () => {
    h.aiAllowed.mockResolvedValue(false)
    h.session.customer_lang = 'te'
    await runSupportTurn('s-1')
    expect(h.botPayload).toHaveBeenCalledWith('Where is my order?', [], expect.any(Array), expect.any(Function), 'Halo అసిస్టెంట్', true)
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'bot', lang: 'te' }))
  })

  it("the menu bot of a store abroad gets that store's words", async () => {
    h.aiAllowed.mockResolvedValue(false)
    h.getStoreRegion.mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    await runSupportTurn('s-1')
    const [, , , t, , india] = h.botPayload.mock.calls[0] as any[]
    expect(india).toBe(false)
    expect(t('support.bot.action.checkPincode')).toBe('Check Postcode')
  })

  it("a handover with no words of the model's says so in the chat's language", async () => {
    h.session.customer_lang = 'gu'
    vi.mocked(runSupportTool).mockResolvedValue({ handoff: { reason: 'refund dispute', summary: 'wants a person' } } as any)
    h.aiChat
      .mockResolvedValueOnce({ content: '', toolCalls: [{ id: 'c1', name: 'hand_off', arguments: {} }], provider: 'anthropic', model: 'm' })
      .mockResolvedValueOnce({ content: '', provider: 'anthropic', model: 'm' })
    await runSupportTurn('s-1')
    expect(h.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'ai', text: expect.stringMatching(/^અમે અમારી ટીમમાંથી/), lang: 'gu' }))
    expect(h.handOff).toHaveBeenCalledWith('s-1', 'refund dispute', 'wants a person')
  })
})
