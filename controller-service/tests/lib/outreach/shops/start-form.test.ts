// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callValues } from '@controller/lib/outreach/shops/call-values'
import { TRADES, type ShopRow } from '@controller/lib/outreach/shops/model'
import { handToStartForm, startRow, takeStartValues } from '@controller/lib/outreach/shops/start-form'
import { parseInputs, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'

const shop = (o: Partial<ShopRow> = {}): ShopRow => ({
  id: 'b1', ref: 'node/1', name: 'Mala Silks', trade: 'clothes', country: 'IN', region: 'IN-TN', city: 'Madurai', address: '4 East Street, 625001', language: 'ta',
  phone: '+919876543210', email: null, website: null, social: null, hours: 'Mo-Sa 10:00-20:00; Su off', way: 'call', listedAt: null, status: 'found', createdAt: '2026-12-28T00:00:00.000Z', ...o,
})
const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())

describe('the handover to the start form', () => {
  it('is read once', () => {
    expect(handToStartForm({ phone: '+919876543210' })).toBe(true)
    expect(takeStartValues()).toEqual({ phone: '+919876543210' })
    expect(takeStartValues()).toBeNull()
    expect(store.size).toBe(0)
  })

  it('takes nothing that is no set of values, and does without a storage', () => {
    for (const v of ['[1]', '"x"', 'null', '{broken']) {
      store.set('outreach:start-inputs', v)
      expect(takeStartValues(), v).toBeNull()
      expect(store.size, v).toBe(0)
    }
    vi.stubGlobal('sessionStorage', undefined)
    expect(handToStartForm({ city: 'Madurai' })).toBe(false)
    expect(takeStartValues()).toBeNull()
  })

  it('fills only what the workflow asks for, and only choices it offers', () => {
    const inputs = parseInputs([
      { name: 'phone', type: 'phone', required: true },
      { name: 'source', type: 'select', options: ['google_maps', 'open_map'] },
      { name: 'language', type: 'select', options: ['en', 'ta'] },
      { name: 'reviews', type: 'long_text' },
    ])
    expect(startRow(inputs, { phone: '+919876543210', source: 'open_map', language: 'pa', city: 'Madurai' })).toEqual({ phone: '+919876543210', source: 'open_map' })
    expect(startRow([], { phone: '1' })).toEqual({})
  })
})

describe('a listed shop as the inputs of a call', () => {
  it('says what the map knows, and nothing it does not know', () => {
    expect(callValues(shop())).toEqual({
      business_name: 'Mala Silks', phone: '+919876543210', category: 'clothes shop', city: 'Madurai', address: '4 East Street, 625001', language: 'ta',
      hours: 'Mon–Sat: 10:00 am–8:00 pm, Sun: closed', source: 'open_map',
    })
    expect(Object.keys(callValues(shop({ city: null, address: null, hours: 'by appointment' })))).toEqual(['business_name', 'phone', 'category', 'language', 'source'])
    for (const trade of TRADES) expect(callValues(shop({ trade })).category, trade).toMatch(/^[a-z ]+ shop$/)
  })

  it.each(['showcase-call', 'showcase-short-calls'])('has what the workflow "%s" must be given', key => {
    const inputs = workflowInputs(getWorkflowTemplate(key)!.file.workflow.graph)
    const row = startRow(inputs, callValues(shop()))
    expect(inputs.filter(i => i.required).map(i => i.name)).toContain('phone')
    // The source is picked by hand while the open map is not among the workflow's choices.
    expect(inputs.filter(i => i.required && !row[i.name]).map(i => i.name).filter(n => n !== 'source')).toEqual([])
    expect(row).toMatchObject({ business_name: 'Mala Silks', phone: '+919876543210', category: 'clothes shop', hours: 'Mon–Sat: 10:00 am–8:00 pm, Sun: closed' })
  })
})
