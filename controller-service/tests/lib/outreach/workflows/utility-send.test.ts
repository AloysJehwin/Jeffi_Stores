// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ callTool: vi.fn(), log: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ currentRunLog: () => ({ add: h.log }) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ callTool: (...a: unknown[]) => h.callTool(...a), actorOf: () => 'workflow:w', errText: String }))

import { noteRefusal } from '@controller/lib/outreach/send-refusal'
import { sendTemplate } from '@controller/lib/outreach/workflows/nodes/library-send'

const ctx = (contact: Record<string, unknown> = {}) => ({ contact: { id: 'c', program: 'showcase', kind: 'lead', ...contact }, config: {} }) as any
const why = (slug: string, reason: string) => `WhatsApp template ${slug} was not sent: ${reason}`

beforeEach(() => vi.clearAllMocks())

describe('a workflow template send on WhatsApp', () => {
  it('never sends a marketing template, tool-filled or from the library', async () => {
    const refused = 'it is not a utility template, and workflows send utility templates only'
    expect(await sendTemplate(ctx({ program: 'store', kind: 'shopper' }), 'whatsapp', 'cart/abandoned', {})).toEqual({ ok: false, status: 403, error: why('cart/abandoned', refused) })
    expect(await sendTemplate(ctx(), 'whatsapp', 'lead/intro', {})).toMatchObject({ ok: false, error: why('lead/intro', refused) })
    expect(h.callTool).not.toHaveBeenCalled()
    expect(h.log).toHaveBeenCalledWith(expect.objectContaining({ level: 'warn', message: why('lead/intro', refused) }))
  })

  it("gives the node the reason a tool only calls 'failed'", async () => {
    h.callTool.mockImplementationOnce(async () => {
      noteRefusal('outreach/callback', 'template_not_approved')
      return { ok: false, status: 200, error: 'failed' }
    })
    expect(await sendTemplate(ctx(), 'whatsapp', 'callback', {})).toMatchObject({ ok: false, error: why('outreach/callback', 'it is not approved on the sending WhatsApp number yet') })
    h.callTool.mockResolvedValueOnce({ ok: false, status: 200, error: 'no_consent' })
    expect(await sendTemplate(ctx(), 'whatsapp', 'callback', {})).toMatchObject({ error: 'no_consent' })
  })
})
