import { describe, it, expect } from 'vitest'
import { defaultChoices, matchRequirements, reqKey, unresolvedItems, type SetupSources } from '@controller/lib/outreach/workflows/template-match'

const src = (over: Partial<SetupSources> = {}): SetupSources => ({
  agents: [{ id: 'a1', slug: 'lead-qualifier', title: 'Lead qualifier' }, { id: 'a2', slug: 'other', title: 'Other' }],
  lists: [{ id: 'l1', name: 'May leads' }],
  workflows: [{ id: 'w1', name: 'Error handler' }],
  whatsappTemplates: [{ slug: 'details_needed', name: 'Details needed' }],
  smsTemplates: [],
  secrets: ['CRM_TOKEN'],
  libraryAgents: ['showcase-offer'],
  ...over,
})

const reqs = [
  { kind: 'agent', name: 'lead-qualifier' },
  { kind: 'agent', name: 'showcase-offer' },
  { kind: 'agent', name: 'customer-support' },
  { kind: 'list', name: 'may leads' },
  { kind: 'workflow', name: 'Error handler' },
  { kind: 'whatsapp_template', name: 'details_needed' },
  { kind: 'sms_template', name: 'otp' },
  { kind: 'secret', name: 'CRM_TOKEN' },
  { kind: 'secret', name: 'MISSING_KEY' },
] as const

describe('matchRequirements', () => {
  const items = matchRequirements(reqs, src())
  const by = (key: string) => items.find(i => i.key === key)!

  it('matches by slug or name, ignoring case, and gives the ids to pick from', () => {
    expect(by('agent:lead-qualifier').matched).toBe('a1')
    expect(by('agent:lead-qualifier').options.map(o => o.value)).toEqual(['a1', 'a2'])
    expect(by('list:may leads').matched).toBe('l1')
    expect(by('workflow:Error handler').matched).toBe('w1')
    expect(by('whatsapp_template:details_needed').matched).toBe('details_needed')
    expect(by('sms_template:otp').matched).toBeNull()
  })

  it('offers to create an agent from the library only when it is missing and the library has it', () => {
    expect(by('agent:showcase-offer')).toMatchObject({ matched: null, canCreate: true })
    expect(by('agent:customer-support')).toMatchObject({ matched: null, canCreate: false })
    expect(by('agent:lead-qualifier').canCreate).toBe(false)
  })

  it('reports a secret as set or missing by name', () => {
    expect(by('secret:CRM_TOKEN').matched).toBe('CRM_TOKEN')
    expect(by('secret:MISSING_KEY').matched).toBeNull()
    expect(by('secret:CRM_TOKEN').options).toEqual([])
  })

  it('defaultChoices keeps the matches; the rest is unresolved until picked, created or left', () => {
    const choices = defaultChoices(items)
    expect(choices['agent:lead-qualifier']).toEqual({ use: 'a1' })
    expect(choices['secret:CRM_TOKEN']).toBeUndefined()
    expect(unresolvedItems(items, choices).map(i => i.key)).toEqual(['agent:showcase-offer', 'agent:customer-support', 'sms_template:otp', 'secret:MISSING_KEY'])
    const done = { ...choices, 'agent:showcase-offer': { create: true }, 'agent:customer-support': { use: 'a2' }, 'sms_template:otp': { leave: true }, 'secret:MISSING_KEY': { leave: true } }
    expect(unresolvedItems(items, done)).toEqual([])
  })

  it('reqKey is kind:name', () => {
    expect(reqKey({ kind: 'agent', name: 'x' })).toBe('agent:x')
  })
})
