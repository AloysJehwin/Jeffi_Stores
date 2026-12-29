// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fakeDb, CONTACT, type FakeDb } from './wa-fake-db'

const h = vi.hoisted(() => ({
  db: null as any,
  runAgentTurn: vi.fn(),
  markRead: vi.fn(),
  keep: vi.fn(),
}))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.db.pool }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ runAgentTurn: h.runAgentTurn }))
vi.mock('@/lib/shared/whatsapp', () => ({ markWhatsAppRead: h.markRead, sendWhatsAppDirect: vi.fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/support/translate', () => ({
  detectLang: (t: string, fallback?: string | null) => (/[ऀ-ॿ]/.test(t) ? 'hi' : /[஀-௿]/.test(t) ? 'ta' : fallback ?? 'en'),
}))
vi.mock('@controller/lib/team-whatsapp/timeline', () => import('./team-timeline-stub'))
vi.mock('@controller/lib/outreach/reply-files', () => ({ keepReplyMedia: h.keep }))

import { briefFromArgs, handleOutreachInbound, isOptOut, OPT_OUT_CONFIRMATION, replyLanguage, routeOutreachWhatsApp } from '@controller/lib/outreach/inbound'
import { saidNo } from '@controller/lib/outreach/said-no'
import { emitWorkflowEvent } from '@controller/lib/outreach/workflows/engine'

let db: FakeDb
const msg = (text: string, id = 'wamid.1') => ({ from: 'whatsapp:+919876543210', text, providerMessageId: id, receivedAt: new Date() })
const out = () => db.messages.filter(m => m.direction === 'out')
const kinds = () => db.events.map(e => e.kind)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = fakeDb()
  h.db = db
  db.contact = { ...CONTACT }
  h.runAgentTurn.mockResolvedValue({ action: 'no_reply', tools: [] })
  vi.stubEnv('OUTREACH_TEST_MODE', '1')
})
afterEach(() => vi.unstubAllEnvs())

describe('isOptOut', () => {
  it.each([
    'STOP', 'stop.', ' Stop 🙏', 'unsubscribe', 'Please unsubscribe me', "Don’t message me again", 'do not contact me', 'opt out',
    'बंद करो', 'मुझे मैसेज मत भेजो', 'band karo', 'bhai message mat karo', 'pareshan mat karo',
    'நிறுத்து', 'எனக்கு செய்தி அனுப்ப வேண்டாம்', 'ఆపండి', 'దయచేసి మెసేజ్‌లు పంపవద్దు', 'ನಿಲ್ಲಿಸಿ', 'ದಯವಿಟ್ಟು ಮೆಸೇಜ್ ಮಾಡಬೇಡಿ',
    'നിർത്തുക', 'ദയവായി മെസ്സേജ് അയക്കരുത്', 'थांबवा', 'मला मेसेज करू नका', 'বন্ধ করুন', 'আমাকে মেসেজ করবেন না', 'બંધ કરો', 'મને મેસેજ ન કરો',
  ])('%s opts out', text => expect(isOptOut(text)).toBe(true))

  it.each(['We stop selling at 9 pm', 'our shop is closed on Sunday', 'दुकान रविवार को बंद रहती है', 'Send the photos please', 'one stop shop', ''])(
    '%s does not',
    text => expect(isOptOut(text)).toBe(false)
  )
})

describe('saidNo', () => {
  it.each([
    'Not interested, thanks', 'We are not interested', 'vendam', 'Vendam sir 🙏', 'Please remove my website', 'please remove it', 'No thanks',
    'no', 'Kindly delete my website.', "I don't want a website", 'नहीं चाहिए', 'वेबसाइट नहीं चाहिए', 'nahi chahiye bhai', 'मुझे रुचि नहीं है',
    'வேண்டாம்', 'எனக்கு ஆர்வம் இல்லை', 'website vendam anna', 'వద్దు', 'ಬೇಡ', 'വേണ്ട', 'नको', 'লাগবে না', 'નથી જોઈતું',
  ])('%s is a no', text => expect(saidNo(text)).toBe(true))

  it.each([
    "Don't show my phone number", 'போன் நம்பர் போட வேண்டாம்', 'Remove my website\'s old photo', 'Please remove the price list from the page',
    "I don't want the website to show my number", 'No interest on EMI, open 9 to 9', 'नहीं, हम रविवार को भी खुले हैं', 'Not on Sundays',
    "Don't call before 10", 'Thank you', 'Open 10 am to 9 pm, 12 Main Road', '',
  ])('%s is not', text => expect(saidNo(text)).toBe(false))
})

describe('replyLanguage', () => {
  it("answers in the message's language, else the contact's", () => {
    expect(replyLanguage({ language: 'en' }, 'हमारी दुकान 9 बजे खुलती है')).toBe('hi')
    expect(replyLanguage({ language: 'ta' }, 'ok thanks')).toBe('ta')
    expect(replyLanguage({ language: null }, 'ok')).toBe('en')
  })
})

describe('routeOutreachWhatsApp', () => {
  it('lets a number with no active outreach contact go on to the usual routing', async () => {
    db.contact = null
    expect(await routeOutreachWhatsApp(msg('hi'))).toBe(false)
    expect(db.messages).toEqual([])
  })

  it('lets the message through when the lookup itself fails', async () => {
    h.db = { pool: { query: vi.fn().mockRejectedValue(new Error('db down')) } }
    expect(await routeOutreachWhatsApp(msg('hi'))).toBe(false)
  })

  it('keeps a matched contact even when handling fails, and audits the failure', async () => {
    db.query.mockImplementationOnce(async () => ({ rows: [db.contact] })).mockImplementationOnce(async () => {
      throw new Error('insert failed')
    })
    expect(await routeOutreachWhatsApp(msg('hi'))).toBe(true)
    expect(kinds()).toEqual(['whatsapp_inbound_failed'])
  })

  it('stores the message, opens the 24h window and hands the turn to the agent', async () => {
    h.runAgentTurn.mockResolvedValue({ action: 'replied', reply: 'Thanks Ravi!', tools: [] })
    expect(await routeOutreachWhatsApp(msg('Hi, I got the link'))).toBe(true)
    expect(db.messages.map(m => m.direction)).toEqual(['in'])
    expect(h.runAgentTurn).toHaveBeenCalledWith({ contact: db.contact, channel: 'whatsapp', trigger: { kind: 'inbound', messageId: 'm1' }, language: 'en' })
    expect(new Date(db.contact!.wa_window_expires_at).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000)
    expect(h.markRead).not.toHaveBeenCalled()
  })
})

describe('opt-out', () => {
  it('STOP opts out at once: status, suppression and one confirmation, with no model turn', async () => {
    const r = await handleOutreachInbound(db.contact as any, msg('STOP'))
    expect(r).toEqual({ action: 'opted_out', confirmed: true })
    expect(db.contact!.status).toBe('opted_out')
    expect(db.contact!.opted_out_at).toBeInstanceOf(Date)
    expect(db.suppressed.has(CONTACT.phone)).toBe(true)
    expect(out().map(m => m.body)).toEqual([OPT_OUT_CONFIRMATION.en])
    expect(kinds()).toEqual(['whatsapp_in', 'status_change', 'suppression_added', 'whatsapp_out'])
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('confirms in the language they wrote in', async () => {
    await handleOutreachInbound(db.contact as any, msg('मुझे मैसेज मत भेजो'))
    expect(out().map(m => m.body)).toEqual([OPT_OUT_CONFIRMATION.hi])
  })

  it('confirms only once', async () => {
    await handleOutreachInbound(db.contact as any, msg('STOP', 'w1'))
    expect(await handleOutreachInbound(db.contact as any, msg('stop', 'w2'))).toEqual({ action: 'opted_out', confirmed: false })
    expect(out()).toHaveLength(1)
  })

  it('reports an opt-out the agent handled through its optOut tool', async () => {
    h.runAgentTurn.mockResolvedValue({ action: 'opted_out', tools: ['optOut'], confirmed: true })
    expect(await handleOutreachInbound(db.contact as any, msg('please leave me alone now'))).toEqual({ action: 'opted_out', confirmed: true })
    h.runAgentTurn.mockResolvedValue({ action: 'opted_out', tools: [] })
    expect(await handleOutreachInbound(db.contact as any, msg('leave me alone', 'w2'))).toEqual({ action: 'opted_out', confirmed: false })
  })

  it('ignores a provider message it has already handled', async () => {
    await handleOutreachInbound(db.contact as any, msg('STOP'))
    expect(await handleOutreachInbound(db.contact as any, msg('STOP'))).toEqual({ action: 'duplicate' })
  })
})

describe('the agent turn', () => {
  it('passes the reply language the message was written in', async () => {
    await handleOutreachInbound(db.contact as any, msg('हमारी दुकान 9 बजे खुलती है'))
    expect(h.runAgentTurn.mock.calls[0][0]).toMatchObject({ language: 'hi', channel: 'whatsapp' })
  })

  it('returns what the agent did: replied, paused (handed off) or budget (handed off by the cap)', async () => {
    h.runAgentTurn.mockResolvedValueOnce({ action: 'replied', reply: 'Got it!', tools: ['addDetails'] })
    expect(await handleOutreachInbound(db.contact as any, msg('9 to 9', 'w1'))).toEqual({ action: 'replied', reply: 'Got it!', tools: ['addDetails'] })
    h.runAgentTurn.mockResolvedValueOnce({ action: 'paused', tools: [] })
    expect(await handleOutreachInbound(db.contact as any, msg('hello?', 'w2'))).toEqual({ action: 'paused', tools: [] })
    h.runAgentTurn.mockResolvedValueOnce({ action: 'budget', tools: [] })
    expect(await handleOutreachInbound(db.contact as any, msg('again', 'w3'))).toEqual({ action: 'budget', tools: [] })
  })

  it('a failing turn is audited and the message still stays out of the shopper bot', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.runAgentTurn.mockRejectedValue(new Error('runtime down'))
    expect(await routeOutreachWhatsApp(msg('hello'))).toBe(true)
    expect(kinds()).toEqual(['whatsapp_in', 'whatsapp_inbound_failed'])
  })

  it('marks the message read outside test mode', async () => {
    vi.stubEnv('OUTREACH_TEST_MODE', '0')
    expect(await handleOutreachInbound(db.contact as any, msg('ok'))).toEqual({ action: 'no_reply', tools: [] })
    expect(h.markRead).toHaveBeenCalledWith('wamid.1', 'customer')
  })
})

describe('a reply that carries files', () => {
  const PHOTO = { kind: 'image' as const, mime: 'image/jpeg', ref: 'MEDIA-1' }
  const KEPT = `/api/admin/ecom/outreach/contacts/${CONTACT.id}/media/f1`
  const withPhoto = (id: string, text = '') => ({ ...msg(text, id), media: [PHOTO] })
  const replied = (data: Record<string, unknown>) => expect(emitWorkflowEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'whatsapp.reply', data: expect.objectContaining(data) }))

  it('keeps a photo sent without words, names it in the stored chat and hands it to the workflow', async () => {
    h.keep.mockResolvedValueOnce([{ kind: 'image', mime: 'image/jpeg', url: KEPT, name: 'photo-1.jpg', size: 2048, kept: true, fileId: 'f1' }])
    expect(await handleOutreachInbound(db.contact as any, withPhoto('wamid.20'))).toEqual({ action: 'no_reply', tools: [] })
    expect(h.keep).toHaveBeenCalledWith(db.contact, [PHOTO], { number: 'customer', providerMessageId: 'wamid.20' })
    expect(db.messages.map(m => m.body)).toEqual([`[photo: photo-1.jpg, kept at ${KEPT}]`])
    expect(db.events.find(e => e.kind === 'whatsapp_in')!.data).toMatchObject({ has_media: true, media: [{ kind: 'image', mime: 'image/jpeg', kept: true, file_id: 'f1' }] })
    replied({ text: '', hasMedia: true, media: [{ kind: 'image', mime: 'image/jpeg', url: KEPT, name: 'photo-1.jpg', size: 2048 }], mediaUrl: KEPT, mediaKind: 'image' })
  })

  it('still records the message when its files cannot be kept, and says so in it', async () => {
    h.keep.mockRejectedValueOnce(new Error('storage down'))
    expect(await handleOutreachInbound(db.contact as any, withPhoto('wamid.21'))).toEqual({ action: 'no_reply', tools: [] })
    replied({ hasMedia: true, media: [{ kind: 'image', mime: 'image/jpeg', url: '', kept: false, error: 'storage unavailable' }], mediaUrl: '', mediaKind: 'image' })
    h.keep.mockResolvedValueOnce([{ kind: 'image', mime: 'image/jpeg', url: '', kept: false, error: 'too large' }])
    await handleOutreachInbound(db.contact as any, withPhoto('wamid.22', 'our logo'))
    expect(db.messages.map(m => m.body)).toEqual(['[photo, not kept: storage unavailable]', 'our logo\n[photo, not kept: too large]'])
    expect(db.events.filter(e => e.kind === 'whatsapp_in').map(e => e.data.media)).toEqual([[{ kind: 'image', mime: 'image/jpeg', kept: false }], [{ kind: 'image', mime: 'image/jpeg', kept: false }]])
  })

  it('a reply in words only never loads the file store, and the workflow gets empty media fields', async () => {
    await handleOutreachInbound(db.contact as any, msg('open 9 to 9', 'wamid.23'))
    expect(h.keep).not.toHaveBeenCalled()
    expect(db.messages.map(m => m.body)).toEqual(['open 9 to 9'])
    replied({ text: 'open 9 to 9', hasMedia: false, media: [], mediaUrl: '', mediaKind: '' })
  })
})

describe('messages that come close together', () => {
  const PHOTO = { kind: 'image' as const, mime: 'image/jpeg', ref: 'MEDIA-1' }
  const kept = { kind: 'image', mime: 'image/jpeg', url: '/media/f1', name: 'photo-1.jpg', size: 2048, kept: true, fileId: 'f1' }
  const photo = (id: string, text = '') => ({ ...msg(text, id), media: [PHOTO] })
  const given = () => vi.mocked(emitWorkflowEvent).mock.calls.map(c => [c[0].kind, c[0].data?.text])
  const beingReceived = (since: number) => ({ id: 'm1', direction: 'in', template_slug: null, body: '[attachment]', provider_message_id: 'wamid.1', status: 'receiving', created_at: since })

  /** Sends a photo whose download ends when `arrives` is called. */
  const sendSlowPhoto = async (id: string) => {
    let arrives!: () => void
    h.keep.mockImplementationOnce(() => new Promise(r => (arrives = () => r([kept]))))
    const handled = handleOutreachInbound(db.contact as any, photo(id))
    await vi.waitFor(() => expect(h.keep).toHaveBeenCalled())
    return { arrives, handled }
  }

  it('stores a message before its files are fetched, and calls it received once the workflow has it', async () => {
    const seen: unknown[] = []
    const look = () => seen.push([db.messages[0].body, db.messages[0].status])
    h.keep.mockImplementationOnce(async () => {
      look()
      return [kept]
    })
    vi.mocked(emitWorkflowEvent).mockImplementationOnce(async () => {
      look()
      return { resumed: 0 }
    })
    h.runAgentTurn.mockImplementationOnce(async () => {
      look()
      return { action: 'no_reply', tools: [] }
    })
    await handleOutreachInbound(db.contact as any, photo('wamid.1', 'our logo'))
    const whole = 'our logo\n[photo: photo-1.jpg, kept at /media/f1]'
    expect(seen).toEqual([['our logo\n[attachment]', 'receiving'], [whole, 'receiving'], [whole, 'received']])
  })

  it('words sent right after a photo reach the workflow after the photo', async () => {
    const first = await sendSlowPhoto('wamid.1')
    const words = handleOutreachInbound(db.contact as any, msg('here is our logo', 'wamid.2'))
    await vi.waitFor(() => expect(db.messages).toHaveLength(2))
    const more = handleOutreachInbound(db.contact as any, msg('and we open at 9', 'wamid.3'))
    await new Promise(r => setTimeout(r, 50))
    expect(db.messages.map(m => m.status)).toEqual(['receiving', 'receiving', 'receiving'])
    expect(emitWorkflowEvent).not.toHaveBeenCalled()
    first.arrives()
    await Promise.all([first.handled, words, more])
    expect(given()).toEqual([['whatsapp.reply', ''], ['whatsapp.reply', 'here is our logo'], ['whatsapp.reply', 'and we open at 9']])
    expect(db.messages.map(m => [m.provider_message_id, m.status])).toEqual([['wamid.1', 'received'], ['wamid.2', 'received'], ['wamid.3', 'received']])
  })

  it('a photo sent again while it is fetched is handled once', async () => {
    const first = await sendSlowPhoto('wamid.1')
    expect(await handleOutreachInbound(db.contact as any, photo('wamid.1'))).toEqual({ action: 'duplicate' })
    first.arrives()
    await first.handled
    expect(h.keep).toHaveBeenCalledTimes(1)
    expect(db.messages).toHaveLength(1)
    expect(given()).toHaveLength(1)
  })

  it('STOP is not held up by a photo in front of it', async () => {
    const first = await sendSlowPhoto('wamid.1')
    expect(await handleOutreachInbound(db.contact as any, msg('STOP', 'wamid.2'))).toEqual({ action: 'opted_out', confirmed: true })
    expect(db.messages.map(m => m.status).slice(0, 2)).toEqual(['receiving', 'received'])
    first.arrives()
    await first.handled
  })

  it('STOP written under a photo does not wait for the photo either', async () => {
    let status: string | undefined
    h.keep.mockImplementationOnce(async () => {
      status = db.contact!.status
      return [kept]
    })
    expect(await handleOutreachInbound(db.contact as any, photo('wamid.1', 'STOP'))).toEqual({ action: 'opted_out', confirmed: true })
    expect(status).toBe('opted_out')
    expect(out().map(m => m.body)).toEqual([OPT_OUT_CONFIRMATION.en])
    expect(db.messages[0]).toMatchObject({ body: 'STOP\n[photo: photo-1.jpg, kept at /media/f1]', status: 'received' })
  })

  it('a message a crash left behind holds nobody up', async () => {
    db.messages.push(beingReceived(Date.now() - 26_000))
    await handleOutreachInbound(db.contact as any, msg('hello', 'wamid.2'))
    const insert = db.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO outreach_messages'))!
    expect(insert[1][3]).toBe('received')
    expect(given()).toEqual([['whatsapp.reply', 'hello']])
  })

  it('a message whose handling fails holds nobody up either', async () => {
    db.messages.push(beingReceived(Date.now()))
    const run = db.query.getMockImplementation() as (sql: string, p?: unknown[]) => unknown
    db.query.mockImplementation(async (sql: string, p?: unknown[]) => {
      if (sql.includes('UPDATE outreach_contacts SET status')) throw new Error('db down')
      return run(sql, p)
    })
    await expect(handleOutreachInbound(db.contact as any, msg('STOP', 'wamid.2'))).rejects.toThrow('db down')
    expect(db.messages.map(m => m.status)).toEqual(['receiving', 'received'])
  })
})

describe('briefFromArgs', () => {
  it('maps the tool arguments onto the brief and drops empties', () => {
    expect(briefFromArgs({ what_they_do: ' Sweets ', audience: '', language: 'hi', style: 7, contact: { email: '' } })).toEqual({ whatTheyDo: 'Sweets', language: 'hi' })
    expect(briefFromArgs({ language: 'fr' })).toEqual({})
  })
})
