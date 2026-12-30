import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), queryOne: vi.fn(), short: vi.fn(), postMessage: vi.fn(), takeChat: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: m.queryOne, query: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://shop.example' }))
vi.mock('@/lib/messaging/short-links', () => ({ smsShortUrl: m.short }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/whatsapp/products', () => ({ productLink: (u: string) => `${u}${u.includes('?') ? '&' : '?'}utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox`, takeChat: m.takeChat }))

import { listChatLinks, sendLinkToChat } from '@/lib/whatsapp/links'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const ID = '11111111-1111-4111-8111-111111111111'
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_window_expires_at: new Date(Date.now() + 3600_000).toISOString(), ...over }) as any

beforeEach(() => {
  vi.resetAllMocks()
  m.takeChat.mockImplementation(async (s: any) => s)
  m.short.mockImplementation(async (u: string) => `https://img.example/JEFFIS/${u.length}`)
  m.postMessage.mockResolvedValue({ id: 'm1' })
})

describe('listChatLinks', () => {
  it('lists live offers then collections, filtered by the search text', async () => {
    m.queryMany.mockResolvedValueOnce([{ id: 'o1', title: 'Diwali', subtitle: 'sale' }]).mockResolvedValueOnce([{ id: 'c1', title: 'Hand Tools' }])
    expect(await listChatLinks(' di% ')).toEqual([
      { kind: 'offer', id: 'o1', title: 'Diwali', subtitle: 'sale' },
      { kind: 'collection', id: 'c1', title: 'Hand Tools', subtitle: null },
    ])
    expect(m.queryMany.mock.calls[0][1][0]).toBe('%di\\%%')
    expect(m.queryMany.mock.calls[0][0]).toContain('ends_at >= now()')
  })
})

describe('sendLinkToChat', () => {
  it('sends an offer as a short link with the inbox UTM tags', async () => {
    m.queryOne.mockResolvedValue({ title: 'Diwali', slug: 'diwali' })
    await sendLinkToChat(session(), { kind: 'offer', id: ID }, agent)
    expect(m.short).toHaveBeenCalledWith('https://shop.example/products?offer=diwali&utm_source=whatsapp&utm_medium=chat&utm_campaign=inbox')
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', adminId: 'a1', text: expect.stringMatching(/^Diwali\nhttps:\/\/img\.example\/JEFFIS\//) }))
  })

  it('sends a collection (category) page', async () => {
    m.queryOne.mockResolvedValue({ name: 'Hand Tools', slug: 'hand-tools' })
    await sendLinkToChat(session(), { kind: 'collection', id: ID }, agent)
    expect(m.short.mock.calls[0][0]).toContain('https://shop.example/categories/hand-tools?utm_source=whatsapp')
  })

  it('window closed is 409 window_closed; an unknown or ended one is 404', async () => {
    await expect(sendLinkToChat(session({ wa_window_expires_at: null }), { kind: 'offer', id: ID }, agent)).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    m.queryOne.mockResolvedValue(null)
    await expect(sendLinkToChat(session(), { kind: 'offer', id: ID }, agent)).rejects.toMatchObject({ status: 404 })
    await expect(sendLinkToChat(session(), { kind: 'offer', id: 'nope' }, agent)).rejects.toMatchObject({ status: 404 })
    expect(m.postMessage).not.toHaveBeenCalled()
  })
})
