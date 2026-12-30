import { vi, describe, it, expect, beforeEach } from 'vitest'

const getProviderPolicy = vi.hoisted(() => vi.fn())
vi.mock('@/lib/providers/policy', () => ({ getProviderPolicy }))
const { billingTenantId, getTenantSender } = vi.hoisted(() => ({
  billingTenantId: vi.fn(async (): Promise<string> => '00000000-0000-0000-0000-000000000000'),
  getTenantSender: vi.fn(async () => null),
}))
vi.mock('@/lib/tenancy/tenant-context', async orig => ({ ...(await orig<any>()), billingTenantId }))
vi.mock('@/lib/messaging/tenant-senders', async orig => ({ ...(await orig<any>()), getTenantSender }))
const messagingRows = vi.hoisted(() => vi.fn(async (): Promise<{ slug: string; enabled: boolean; priority: number }[]> => []))
vi.mock('@/lib/shared/messaging/registry', () => ({ messagingRows }))

import { getSmsProvider, getWhatsAppProvider, messagingProviderReadiness, messagingEffective } from '@/lib/shared/messaging'
import { twilioSmsProvider, twilioWhatsAppProvider } from '@/lib/shared/messaging/twilio-provider'
import { awsSmsProvider, awsWhatsAppProvider } from '@/lib/shared/messaging/aws-provider'
import { metaWhatsAppProvider } from '@/lib/shared/messaging/meta-provider'

const ready = (o: { tsms?: boolean; twa?: boolean; asms?: boolean; awa?: boolean }) => {
  vi.spyOn(twilioSmsProvider, 'configured', 'get').mockReturnValue(!!o.tsms)
  vi.spyOn(twilioWhatsAppProvider, 'configured', 'get').mockReturnValue(!!o.twa)
  vi.spyOn(awsSmsProvider, 'configured', 'get').mockReturnValue(!!o.asms)
  vi.spyOn(awsWhatsAppProvider, 'configured', 'get').mockReturnValue(!!o.awa)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  messagingRows.mockResolvedValue([])
  ready({ tsms: true, twa: true, asms: true, awa: true })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('provider registry switches and priority', () => {
  const rows = (...r: [string, boolean, number][]) => messagingRows.mockResolvedValue(r.map(([slug, enabled, priority]) => ({ slug, enabled, priority })))

  it('skips a switched-off choice for the next enabled account by priority', async () => {
    getProviderPolicy.mockResolvedValue({ smsProvider: 'twilio', whatsappProvider: 'meta' })
    rows(['twilio', false, 10], ['aws', true, 20], ['meta', true, 30])
    expect(await getSmsProvider()).toBe(awsSmsProvider)
    vi.spyOn(metaWhatsAppProvider, 'configured', 'get').mockReturnValue(true)
    expect(await getWhatsAppProvider()).toBe(metaWhatsAppProvider)
  })

  it('falls through unconfigured accounts in priority order', async () => {
    ready({ tsms: false, twa: false, asms: false, awa: true })
    vi.spyOn(metaWhatsAppProvider, 'configured', 'get').mockReturnValue(false)
    getProviderPolicy.mockResolvedValue({ smsProvider: 'twilio', whatsappProvider: 'meta' })
    rows(['twilio', true, 10], ['aws', true, 20], ['meta', true, 30])
    expect(await getWhatsAppProvider()).toBe(awsWhatsAppProvider)
    expect(await getSmsProvider()).toBe(twilioSmsProvider)
  })

  it('sends nothing when every account of a channel is switched off', async () => {
    getProviderPolicy.mockResolvedValue({ smsProvider: 'aws', whatsappProvider: 'twilio' })
    rows(['twilio', false, 10], ['aws', false, 20])
    const sms = await getSmsProvider()
    expect(sms.configured).toBe(false)
    await expect(sms.sendText('+919000000000', 'hi')).rejects.toThrow(/switched off/)
  })
})

describe('messaging provider selector', () => {
  it('returns the Twilio provider when the policy is twilio', async () => {
    getProviderPolicy.mockResolvedValue({ smsProvider: 'twilio', whatsappProvider: 'twilio' })
    expect(await getSmsProvider()).toBe(twilioSmsProvider)
    expect(await getWhatsAppProvider()).toBe(twilioWhatsAppProvider)
  })

  it('returns the AWS provider when the policy is aws', async () => {
    getProviderPolicy.mockResolvedValue({ smsProvider: 'aws', whatsappProvider: 'aws' })
    expect(await getSmsProvider()).toBe(awsSmsProvider)
    expect(await getWhatsAppProvider()).toBe(awsWhatsAppProvider)
  })

  it('picks per channel and reads the current store policy', async () => {
    getProviderPolicy.mockResolvedValue({ smsProvider: 'aws', whatsappProvider: 'twilio' })
    expect(await getSmsProvider()).toBe(awsSmsProvider)
    expect(await getWhatsAppProvider()).toBe(twilioWhatsAppProvider)
    expect(getProviderPolicy).toHaveBeenCalledWith()
  })

  it("leaves a store without its own number unconfigured instead of sending from the flagship's", async () => {
    billingTenantId.mockResolvedValueOnce('t1').mockResolvedValueOnce('t1')
    expect((await getSmsProvider()).configured).toBe(false)
    expect((await getWhatsAppProvider('admin')).configured).toBe(false)
    expect(getProviderPolicy).not.toHaveBeenCalled()
  })

  it('fails closed when the tenant cannot be resolved: no provider, never the platform numbers', async () => {
    billingTenantId.mockRejectedValueOnce(new Error('no tenant')).mockRejectedValueOnce(new Error('no tenant'))
    expect((await getSmsProvider()).configured).toBe(false)
    expect((await getWhatsAppProvider()).configured).toBe(false)
    expect(getProviderPolicy).not.toHaveBeenCalled()
  })

  it('falls back to Twilio when the policy resolver throws', async () => {
    getProviderPolicy.mockRejectedValue(new Error('down'))
    expect(await getSmsProvider()).toBe(twilioSmsProvider)
    expect(await getWhatsAppProvider()).toBe(twilioWhatsAppProvider)
  })

  it('falls back to Twilio when AWS is chosen but not configured, and to AWS when Twilio is chosen but not configured', async () => {
    ready({ tsms: true, twa: true })
    getProviderPolicy.mockResolvedValue({ smsProvider: 'aws', whatsappProvider: 'aws' })
    expect(await getSmsProvider()).toBe(twilioSmsProvider)
    expect(await getWhatsAppProvider()).toBe(twilioWhatsAppProvider)
    ready({ asms: true, awa: true })
    getProviderPolicy.mockResolvedValue({ smsProvider: 'twilio', whatsappProvider: 'twilio' })
    expect(await getSmsProvider()).toBe(awsSmsProvider)
    expect(await getWhatsAppProvider()).toBe(awsWhatsAppProvider)
  })

  it('keeps the chosen provider when neither is configured, and honours it when it is configured', async () => {
    ready({})
    getProviderPolicy.mockResolvedValue({ smsProvider: 'aws', whatsappProvider: 'twilio' })
    expect(await getSmsProvider()).toBe(awsSmsProvider)
    expect(await getWhatsAppProvider()).toBe(twilioWhatsAppProvider)
    ready({ tsms: true, asms: true })
    expect(await getSmsProvider()).toBe(awsSmsProvider)
  })

  it("never falls back for a store's own sender row", async () => {
    billingTenantId.mockResolvedValue('t1')
    ready({ tsms: true, twa: true })
    getTenantSender.mockResolvedValue({ provider: 'aws', sender: 'S', config: {}, tenantId: 't1', channel: 'sms', audience: 'customer' } as any)
    expect((await getSmsProvider()).name).toBe('aws')
    getTenantSender.mockResolvedValue({ provider: 'twilio', sender: 'S', config: {}, tenantId: 't1', channel: 'whatsapp', audience: 'customer' } as any)
    expect((await getWhatsAppProvider()).name).toBe('twilio')
    expect(getProviderPolicy).not.toHaveBeenCalled()
  })

  it('reports the effective provider and what the chosen one needs', () => {
    ready({ tsms: true, twa: true })
    const e = messagingEffective({ sms: 'aws', whatsapp: 'twilio' })
    expect(e.sms).toMatchObject({ chosen: 'aws', effective: 'twilio', fellBack: true })
    expect(e.sms.needs).toMatch(/AWS_SMS_ORIGINATION/)
    expect(e.whatsapp).toMatchObject({ chosen: 'twilio', effective: 'twilio', fellBack: false, needs: null })
    expect(messagingEffective({ whatsapp: 'aws' }).whatsapp.needs).toMatch(/AWS_WHATSAPP_PHONE_NUMBER_ID/)
    ready({})
    expect(messagingEffective().sms).toMatchObject({ chosen: 'twilio', effective: null, fellBack: false })
    ready({ asms: true })
    expect(messagingEffective({ sms: 'twilio' }).sms).toMatchObject({ effective: 'aws', fellBack: true })
  })

  it('the AWS stub is not configured, reports not ready, and throws on send', async () => {
    ready({})
    expect(awsSmsProvider.configured).toBe(false)
    expect(messagingProviderReadiness().sms.aws).toBe(false)
    expect(messagingProviderReadiness().whatsapp.aws).toBe(false)
    await expect(awsSmsProvider.sendText('+919999999999', 'hi')).rejects.toThrow()
    await expect(awsWhatsAppProvider.sendTemplate('+919999999999', 'HX1', {})).rejects.toThrow()
  })
})
