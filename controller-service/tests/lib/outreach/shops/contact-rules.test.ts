// @vitest-environment node
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTACT_RULES, OPEN_COUNTRIES, SHOP_WAYS, wayFor } from '@controller/lib/outreach/shops/contact-rules'
import { SHOP_TRADES, TRADES, tradeOf } from '@controller/lib/outreach/shops/model'
import { SHOP_REGIONS, regionOf } from '@controller/lib/outreach/shops/regions'
import { SIGNUP_ALLOWLIST } from '@controller/lib/region/signup-countries'

const both = { phone: '+919876543210', email: 'a@b.example' }

describe('contact rules', () => {
  it('opens a country only with an official source and the day it was read', () => {
    for (const [country, rule] of Object.entries(CONTACT_RULES)) {
      expect(rule.source, country).toMatch(/^https:\/\/www\.(trai\.gov\.in|ftc\.gov|legislation\.gov\.au|irishstatutebook\.ie|gov\.uk|gesetze-im-internet\.de)\//)
      expect(rule.read, country).toMatch(/^20\d\d-\d\d-\d\d$/)
      if (rule.state === 'open') expect(rule.ways.length, country).toBeGreaterThan(0)
    }
    expect(OPEN_COUNTRIES).toEqual(['IN', 'US', 'AU'])
  })

  it('lets the AI caller call in India only, and WhatsApp is never a first contact', () => {
    expect(Object.keys(CONTACT_RULES).filter(c => CONTACT_RULES[c].ways.includes('call'))).toEqual(['IN'])
    expect(SHOP_WAYS).not.toContain('whatsapp')
  })

  it('gives no way where a country is on hold, closed or not read', () => {
    for (const country of ['IE', 'GB', 'DE', 'FR', 'SG', '', 'constructor']) expect(wayFor(country, both), country).toBeNull()
    expect(wayFor('IN', { phone: null, email: 'a@b.example' })).toBeNull()
    expect(wayFor('US', { phone: '+12165550100', email: null })).toBeNull()
    expect(wayFor('US', both)).toBe('mail')
  })

  it('is written down, country by country, with the same source', () => {
    const doc = fs.readFileSync(new URL('../../../../../infra/docs/SHOP_CONTACT_RULES.md', import.meta.url), 'utf8')
    for (const [country, rule] of Object.entries(CONTACT_RULES)) expect(doc, country).toContain(rule.source)
  })
})

describe('regions and trades', () => {
  it('has the states of every open country, each once, where a store can be opened', () => {
    expect(OPEN_COUNTRIES.map(c => SHOP_REGIONS[c].length)).toEqual([36, 51, 8])
    for (const c of OPEN_COUNTRIES) {
      expect(SIGNUP_ALLOWLIST).toContain(c)
      const codes = SHOP_REGIONS[c].map(r => r.code)
      expect(new Set(codes).size).toBe(codes.length)
      for (const r of SHOP_REGIONS[c]) expect(r.code).toMatch(new RegExp(`^${c}-[A-Z]{2,3}$`))
    }
    expect(regionOf('IN-TN')).toMatchObject({ name: 'Tamil Nadu', language: 'ta' })
    expect(regionOf('IN-XX')).toBeNull()
    expect(regionOf('DE-BE')).toBeNull()
  })

  it('names each kind of shop once and none that sells services or regulated goods', () => {
    const values = TRADES.flatMap(t => [...SHOP_TRADES[t]] as string[])
    expect(new Set(values).size).toBe(values.length)
    for (const no of ['hairdresser', 'beauty', 'chemist', 'medical_supply', 'alcohol', 'tobacco', 'e-cigarette', 'weapons', 'travel_agency']) expect(tradeOf(no), no).toBeNull()
    expect(tradeOf('jewelry')).toBe('jewellery')
    expect(tradeOf(undefined)).toBeNull()
  })
})
