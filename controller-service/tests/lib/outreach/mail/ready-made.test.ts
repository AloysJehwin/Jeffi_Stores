import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAnswer } from '@controller/lib/outreach/mail/answer'
import { composeMail } from '@controller/lib/outreach/mail/compose'
import { mailValues } from '@controller/lib/outreach/shops/call-values'
import type { ShopRow } from '@controller/lib/outreach/shops/model'
import { subjectInput, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { specNeedsContact } from '@controller/lib/outreach/workflows/node-manifest/types'
import { renderTemplateAsync } from '@controller/lib/outreach/workflows/template'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'

// The ready-made workflow "Store preview by email" and the words it sends.

const graph = getWorkflowTemplate('store-preview-email')!.build({ showcaseAgentId: '' })
const step = (id: string) => graph.nodes.find(n => n.id === id)!
const PREVIEW = `https://ecom.jeffistores.in/store-preview/${'x'.repeat(22)}`
const scope = { input: { business_name: 'Sharma Sweets', found_on: 'openstreetmap.org' }, nodes: { preview: { url: PREVIEW } } }
const TEXTS = ['body', 'followUp1', 'followUp2'] as const
const mail = async (key: (typeof TEXTS)[number]) =>
  composeMail(
    {
      token: 'a1'.repeat(16), subject: String(await renderTemplateAsync(step('mail').config.subject, scope)), body: String(await renderTemplateAsync(step('mail').config[key], scope)),
      foundOn: 'openstreetmap.org', previewUrl: PREVIEW, after: null,
    },
    { fromName: 'Asha from Acme Stores', fromAddress: 'asha@acme-mail.example', postalAddress: 'Acme Stores\n12 Test Road\nChennai 600001, India' }
  )
beforeEach(() => void vi.stubEnv('REPLY_MAIL_DOMAIN', 'reply.acme.example'))

describe('Store preview by email', () => {
  it('knows no phone number: a number would make a contact, and contacts get called', () => {
    expect(subjectInput(graph)).toBeNull()
    expect(workflowInputs(graph).filter(i => i.type === 'phone')).toEqual([])
    expect(graph.nodes.filter(n => specNeedsContact(nodeSpec(n.type)!))).toEqual([])
  })

  it('takes everything the shop list knows, under the same names', () => {
    const shop = {
      id: 's1', name: 'Sharma Sweets', email: 'info@sharma-sweets.com', trade: 'food', city: 'Edison', country: 'US', region: 'US-NJ', seen: { note: 'Their page says so', by: 'x', at: '2027-01-05T00:00:00Z' },
    } as unknown as ShopRow
    const names = workflowInputs(graph).map(i => i.name)
    expect(Object.keys(mailValues(shop)).filter(k => !names.includes(k))).toEqual([])
  })

  it.each(TEXTS)('%s shows the preview, is complete and names no price', async key => {
    const m = await mail(key)
    expect(m.subject).toBe('What Sharma Sweets could look like as an online store')
    expect(m.text.split(PREVIEW)).toHaveLength(2)
    expect(m.html).toContain(`${PREVIEW}/picture`)
    expect(m.text).not.toMatch(/\{\{|undefined|[$₹€£]\s?\d|\bfree\b|discount|% off/i)
  })

  it.each(TEXTS)('an interested answer that quotes %s is no "no"', async key => {
    expect(readAnswer(`Yes please, tell me more.\n\n${(await mail(key)).text}`)).toBe('other')
  })

  it('ends every way the emails can end', () => {
    const exits = graph.edges.filter(e => e.from === 'mail').map(e => e.fromPort)
    expect(exits.sort()).toEqual(['failed', 'no_answer', 'replied', 'stopped'])
    for (const n of graph.nodes) if (n.type !== 'end') for (const p of nodeSpec(n.type)!.ports as string[]) expect(graph.edges.some(e => e.from === n.id && e.fromPort === p), `${n.id}.${p}`).toBe(true)
  })
})
