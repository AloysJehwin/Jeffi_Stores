import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ gate: vi.fn(), state: vi.fn(), consent: vi.fn(), window: vi.fn(), onDnd: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ contactGate: (...a: unknown[]) => h.gate(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store', () => ({ shopperConsent: (...a: unknown[]) => h.consent(...a) }))
vi.mock('@controller/lib/outreach/worker', () => ({ inCallingWindow: (...a: unknown[]) => h.window(...a) }))
vi.mock('@controller/lib/outreach/dnd-checked', () => ({ onDndList: (...a: unknown[]) => h.onDnd(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ errText: (e: any) => String(e?.message || 'error') }))

import { contactCheck } from '@controller/lib/outreach/workflows/nodes/contact-check'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const CONTACT = { id: 'c1', phone: '+919876543210', program: 'showcase-offer', kind: 'lead', status: 'new', opted_out_at: null, handoff_at: null, consent_whatsapp_at: null, dnd_status: 'clear' }
const ctx = (config: Record<string, unknown>, contact: Record<string, unknown> = {}) => ({ config, now: NOW, contact: { ...CONTACT, ...contact } }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.gate.mockResolvedValue(null)
  h.state.mockResolvedValue({ enabled: true, test_numbers: [] })
  h.consent.mockResolvedValue({ userId: null, marketingOptOut: false, whatsappOptIn: false })
  h.window.mockReturnValue(true)
  h.onDnd.mockImplementation(async (c: { dnd_status?: string }) => c.dnd_status === 'dnd')
})

describe('contact.check', () => {
  it('is ok for a contact nothing stands in the way of', async () => {
    expect(await contactCheck.execute(ctx({ channel: 'any' }))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, blocked: false, channel: 'any', reason: null, reasons: [] } })
  })

  it('asks the contact gate, which owns the opted-out and suppressed rules, and passes it the contact', async () => {
    h.gate.mockResolvedValueOnce('opted_out')
    const r: any = await contactCheck.execute(ctx({ channel: 'any' }, { opted_out_at: '2026-11-01' }))
    expect(r).toMatchObject({ port: 'blocked', output: { ok: false, blocked: true, reason: 'opted_out', reasons: ['opted_out'] } })
    expect(h.gate.mock.calls[0][0]).toMatchObject({ id: 'c1', opted_out_at: '2026-11-01' })
    h.gate.mockResolvedValueOnce('suppressed')
    expect(await contactCheck.execute(ctx({}))).toMatchObject({ port: 'blocked', output: { reason: 'suppressed' } })
  })

  it('a test number is reachable whatever its status, consent or the hour', async () => {
    h.gate.mockResolvedValue('opted_out')
    h.window.mockReturnValue(false)
    const r: any = await contactCheck.execute({ ...ctx({ channel: 'call' }, { handoff_at: '2026-12-01', dnd_status: 'dnd' }), testRecipient: true })
    expect(r).toMatchObject({ port: 'ok', output: { ok: true, testNumber: true, reasons: [] } })
    expect(h.gate).not.toHaveBeenCalled()
  })

  it('is blocked for a contact handed to a person', async () => {
    expect(await contactCheck.execute(ctx({}, { handoff_at: '2026-12-01' }))).toMatchObject({ port: 'blocked', output: { reason: 'handed_off' } })
  })

  it('is blocked when outreach is off for the program, unless the number is a test number', async () => {
    h.state.mockResolvedValue({ enabled: false, test_numbers: [] })
    expect(await contactCheck.execute(ctx({}))).toMatchObject({ port: 'blocked', output: { reason: 'program_disabled' } })
    h.state.mockResolvedValue({ enabled: false, test_numbers: ['+919876543210'] })
    expect(await contactCheck.execute(ctx({}))).toMatchObject({ port: 'ok' })
    h.state.mockResolvedValue(null)
    expect(await contactCheck.execute(ctx({}))).toMatchObject({ port: 'blocked', output: { reason: 'program_disabled' } })
    h.state.mockRejectedValue(new Error('db'))
    expect(await contactCheck.execute(ctx({}))).toMatchObject({ port: 'blocked', output: { reason: 'program_disabled' } })
  })

  it('lists every reason, the first one as the reason', async () => {
    h.gate.mockResolvedValueOnce('suppressed')
    h.state.mockResolvedValue({ enabled: false, test_numbers: [] })
    const r: any = await contactCheck.execute(ctx({ channel: 'call' }, { handoff_at: 'x', dnd_status: 'dnd' }))
    expect(r.output.reasons).toEqual(['suppressed', 'handed_off', 'program_disabled', 'dnd'])
    expect(r.output.reason).toBe('suppressed')
  })

  describe('for WhatsApp', () => {
    it('needs consent on the contact', async () => {
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }))).toMatchObject({ port: 'blocked', output: { reason: 'no_whatsapp_consent' } })
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }, { consent_whatsapp_at: '2026-11-01' }))).toMatchObject({ port: 'ok' })
      expect(h.consent).not.toHaveBeenCalled()
    })

    it('accepts a shopper’s own order-update opt-in', async () => {
      h.consent.mockResolvedValueOnce({ userId: 'u1', marketingOptOut: false, whatsappOptIn: true })
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }, { kind: 'shopper' }))).toMatchObject({ port: 'ok' })
      expect(h.consent).toHaveBeenCalledWith('+919876543210')
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }, { kind: 'shopper' }))).toMatchObject({ port: 'blocked', output: { reason: 'no_whatsapp_consent' } })
    })

    it('looks any recipient up among the store’s customers when the check is for the store number', async () => {
      h.consent.mockResolvedValueOnce({ userId: 'u1', marketingOptOut: false, whatsappOptIn: true })
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp', from: 'store' }))).toMatchObject({ port: 'ok' })
      expect(h.consent).toHaveBeenCalledWith('+919876543210')
    })

    it('does not look a lead up among the store’s customers', async () => {
      await contactCheck.execute(ctx({ channel: 'whatsapp' }))
      expect(h.consent).not.toHaveBeenCalled()
    })

    it('a consent lookup that fails is no consent', async () => {
      h.consent.mockRejectedValueOnce(new Error('db'))
      expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }, { kind: 'shopper' }))).toMatchObject({ port: 'blocked', output: { reason: 'no_whatsapp_consent' } })
    })
  })

  it('SMS and calls are blocked by DND, WhatsApp is not', async () => {
    expect(await contactCheck.execute(ctx({ channel: 'sms' }, { dnd_status: 'dnd' }))).toMatchObject({ port: 'blocked', output: { reason: 'dnd' } })
    expect(await contactCheck.execute(ctx({ channel: 'call' }, { dnd_status: 'dnd' }))).toMatchObject({ port: 'blocked', output: { reason: 'dnd' } })
    expect(await contactCheck.execute(ctx({ channel: 'any' }, { dnd_status: 'dnd' }))).toMatchObject({ port: 'ok' })
    // SMS and calls ask after the whole number: another contact of it on the list blocks both.
    h.onDnd.mockResolvedValue(true)
    expect(await contactCheck.execute(ctx({ channel: 'call' }))).toMatchObject({ port: 'blocked', output: { reason: 'dnd' } })
    expect(h.onDnd.mock.calls.at(-1)![0]).toMatchObject({ phone: '+919876543210' })
    expect(await contactCheck.execute(ctx({ channel: 'sms' }))).toMatchObject({ port: 'blocked', output: { reason: 'dnd' } })
    expect(h.onDnd.mock.calls.at(-1)![0]).toMatchObject({ phone: '+919876543210' })
    h.onDnd.mockImplementation(async (c: { dnd_status?: string }) => c.dnd_status === 'dnd')
    expect(await contactCheck.execute(ctx({ channel: 'whatsapp' }, { dnd_status: 'dnd', consent_whatsapp_at: 'x' }))).toMatchObject({ port: 'ok' })
  })

  it('a call needs the calling window, asked with the program state and the time', async () => {
    h.window.mockReturnValueOnce(false)
    const r: any = await contactCheck.execute(ctx({ channel: 'call' }))
    expect(r).toMatchObject({ port: 'blocked', output: { reason: 'outside_calling_window' } })
    expect(h.window).toHaveBeenCalledWith(NOW, { enabled: true, test_numbers: [] })
    expect(await contactCheck.execute(ctx({ channel: 'call' }))).toMatchObject({ port: 'ok' })
    h.window.mockClear()
    await contactCheck.execute(ctx({ channel: 'sms' }))
    expect(h.window).not.toHaveBeenCalled()
  })

  it('an unknown channel is checked as any', async () => {
    expect(await contactCheck.execute(ctx({ channel: 'pigeon' }))).toMatchObject({ port: 'ok', output: { channel: 'any' } })
  })

  it('is blocked, never ok, when the check itself fails', async () => {
    h.gate.mockRejectedValueOnce(new Error('db down'))
    expect(await contactCheck.execute(ctx({ channel: 'any' }))).toMatchObject({ port: 'blocked', output: { ok: false, reason: 'check_failed', error: 'db down' } })
  })
})
