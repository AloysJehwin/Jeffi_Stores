import { describe, it, expect, vi } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn(async () => ({ rows: [] })) } }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn() }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn(async () => 'twilio') }))
vi.mock('../src/providers/senders.js', () => ({ tenantSender: vi.fn(async () => null) }))

import { buildDefinition, inboxCatalog, mapMetaStatus, minimalPdf, storeCatalog, submitStoreTemplates } from '../src/wa-meta'
import { PLATFORM_TENANT_ID } from '../src/templates-v2'
import { parseMetaTemplateRef, validateForMeta, metaSamples } from '@jeffi/api-contracts'

const entry = (slug: string) => inboxCatalog().find(t => t.slug === slug)!

describe('inbox template set', () => {
  it('has the six new inbox templates and no outreach / otp / marketing', () => {
    const slugs = inboxCatalog().map(t => t.slug)
    for (const s of ['invoice/document', 'quotation/document', 'order/document', 'payment/request', 'chat/followup', 'chat/start']) expect(slugs).toContain(s)
    expect(slugs.some(s => s.startsWith('outreach/') || s.startsWith('otp/'))).toBe(false)
    expect(inboxCatalog().every(t => t.meta_category === 'UTILITY')).toBe(true)
  })

  it('the store set adds OTP and marketing, and what the platform sends for itself only on its own number', () => {
    const store = storeCatalog('t1').map(t => t.slug)
    expect(store).toEqual(expect.arrayContaining(['otp/verify', 'cart/abandoned', 'order/cod_confirm', 'invoice/due_reminder', 'feedback/nps_request']))
    const own = storeCatalog(PLATFORM_TENANT_ID).map(t => t.slug).filter(s => !store.includes(s))
    expect([...new Set(own.map(s => s.split('/')[0]))].sort()).toEqual(['demo', 'lead', 'ops', 'outreach', 'owner', 'signup', 'support'])
    expect(own.filter(s => s.startsWith('support/'))).toEqual(['support/help_start'])
  })

  it.each(['invoice/document', 'quotation/document', 'order/document', 'payment/request', 'chat/followup', 'chat/start', 'chat/order', 'chat/invoice', 'chat/quotation', 'chat/purchase_order', 'chat/supplier'])('%s passes the Meta checks', slug => {
    const t = entry(slug)
    expect(validateForMeta(t.body, t.blocks, metaSamples(t.body, t.blocks))).toEqual([])
    expect(t.body.endsWith('\n— from {{brand_name}} team')).toBe(true)
  })
})

describe('buildDefinition', () => {
  it('a document template gets a DOCUMENT header, a meta: ref with its slot, and the brand as the 4th body variable', () => {
    const b = buildDefinition(entry('invoice/document'), { headerHandle: 'H' })
    expect(b.headerKind).toBe('document')
    expect(b.name).toBe('invoice_document_v1')
    expect(b.ref).toBe('meta:invoice_document_v1:en|h=5:document')
    expect(parseMetaTemplateRef(b.ref).header).toEqual({ slot: '5', kind: 'document' })
    const c = (b.definition.components as any[])
    expect(c[0]).toEqual({ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: ['H'] } })
    expect(c[1].text).toContain('{{4}}')
    expect(c[1].example.body_text[0]).toHaveLength(4)
  })

  it('the payment request has a URL button slot and a plain template has neither header nor buttons', () => {
    const p = buildDefinition(entry('payment/request'))
    expect(p.ref).toBe('meta:payment_request_v1:en|b=5@0')
    expect(p.headerKind).toBeNull()
    const f = buildDefinition(entry('chat/followup'), { version: 2 })
    expect(f.ref).toBe('meta:chat_followup_v2:en')
    expect(f.category).toBe('UTILITY')
  })
})

describe('helpers', () => {
  it('maps Meta statuses', () => {
    expect([ 'APPROVED', 'PENDING', 'IN_APPEAL', 'REJECTED', 'PAUSED', 'DISABLED' ].map(mapMetaStatus)).toEqual(['approved', 'pending', 'pending', 'rejected', 'paused', 'disabled'])
  })
  it('the sample PDF is well formed', () => {
    const s = minimalPdf().toString('latin1')
    expect(s.startsWith('%PDF-1.4')).toBe(true)
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    const off = Number(/startxref\n(\d+)/.exec(s)![1])
    expect(s.slice(off, off + 4)).toBe('xref')
  })
  it('submitting needs a connected Meta number', async () => {
    await expect(submitStoreTemplates('t1')).rejects.toMatchObject({ status: 409 })
  })
})
