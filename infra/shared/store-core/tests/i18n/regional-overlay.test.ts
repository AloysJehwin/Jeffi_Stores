// A store abroad reads the neutral overlay (infra/shared/i18n/messages/en/intl) in every store app and in its mails;
// an Indian store reads the catalogs exactly as before.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { getTranslations } from 'next-intl/server'
import type { Messages } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { INDIA_REGION, parseStoreRegion } from '@/lib/region/store-region'
import { SURFACES } from '@/lib/i18n/surfaces'
import { storeAbroad } from '../helpers/next-intl'

const m = vi.hoisted(() => ({ region: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/i18n/resolve-locale', () => ({ resolveRequestLocale: async () => 'en' }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))

import { requestConfig } from '@/lib/i18n/request-config'
import { writeMail } from '@/lib/email/recipient'

const GERMANY = parseStoreRegion({ store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' })
const OVERLAY = path.resolve(__dirname, '../../../i18n/messages/en/intl')

const leaves = (tree: Messages, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[prefix + key, value] as [string, string]] : leaves(value, `${prefix}${key}.`))
const overlayTexts = new Map(
  fs.readdirSync(OVERLAY).filter(f => f.endsWith('.json'))
    .flatMap(f => leaves(JSON.parse(fs.readFileSync(path.join(OVERLAY, f), 'utf8')) as Messages, `${f.slice(0, -5)}.`)),
)
const at = (tree: Messages, key: string) => new Map(leaves(tree)).get(key)

async function messagesFor(app: 'storefront' | 'admin' | 'business', region: typeof GERMANY) {
  m.region.mockResolvedValue(region)
  const config = await requestConfig(app)({ requestLocale: Promise.resolve(undefined) })
  return config.messages as Messages
}

describe.each(['storefront', 'admin', 'business'] as const)('the %s request config', app => {
  it('reads India its catalogs unchanged', async () => {
    expect(await messagesFor(app, INDIA_REGION)).toEqual(await loadMessages('en', SURFACES[app].namespaces))
  })

  it('reads a store abroad the overlay where it has a text, and India elsewhere', async () => {
    const india = new Map(leaves(await messagesFor(app, INDIA_REGION)))
    const abroad = new Map(leaves(await messagesFor(app, GERMANY)))
    expect([...abroad.keys()]).toEqual([...india.keys()])
    for (const [key, text] of abroad) expect(text).toBe(overlayTexts.get(key) ?? india.get(key))
  })
})

describe('what a store in Germany reads', () => {
  it('the shop: postcode and tax, not pincode and GST', async () => {
    const abroad = await messagesFor('storefront', GERMANY)
    expect(at(abroad, 'storefront.siteProduct.preview.enterPincode')).toBe('Enter postcode')
    expect(at(abroad, 'storefront.home.benefits.gst.title')).toBe('Invoices for businesses')
    const india = await messagesFor('storefront', INDIA_REGION)
    expect(at(india, 'storefront.siteProduct.preview.enterPincode')).toBe('Enter pincode')
    expect(at(india, 'storefront.home.benefits.gst.title')).toBe('Save up to 18% with GST')
  })

  it('admin: the nearest postcode rule, cash statuses and the tax tile its homepage editor previews', async () => {
    const abroad = await messagesFor('admin', GERMANY)
    expect(at(abroad, 'admin.warehouses.routing.rule.pincode')).toBe('Nearest postcode')
    expect(at(abroad, 'admin.commerce.orders.update.payment.codPending')).toBe('Cash Pending')
    expect(at(abroad, 'storefront.home.benefits.gst.title')).toBe('Invoices for businesses')
    const india = await messagesFor('admin', INDIA_REGION)
    expect(at(india, 'admin.warehouses.routing.rule.pincode')).toBe('Nearest pincode')
    expect(at(india, 'admin.commerce.orders.update.payment.codPending')).toBe('COD Pending')
  })

  it('the business portal: its tax tile and the postcode box', async () => {
    const abroad = await messagesFor('business', GERMANY)
    expect(at(abroad, 'storefront.home.benefits.gst.sub')).toBe('Buy for your company and get an invoice with its name and tax ID.')
    expect(at(abroad, 'storefront.siteProduct.preview.enterPincode')).toBe('Enter postcode')
    expect(at(await messagesFor('business', INDIA_REGION), 'storefront.home.benefits.gst.sub')).toContain('GSTIN')
  })

  it('the cart, the checkout and the portal: help, without the hours no store has set', async () => {
    const support = async (region: typeof GERMANY) => {
      const [shop, portal] = [await messagesFor('storefront', region), await messagesFor('business', region)]
      const keys: [Messages, string][] = [
        [shop, 'checkout.trustBadges.support.title'], [shop, 'checkout.trustBadges.support.text'],
        [shop, 'storefront.skeleton.trust.support'], [shop, 'storefront.skeleton.trust.help'],
        [portal, 'business.checkout.trust.support'], [portal, 'business.checkout.trust.alwaysHelp'],
      ]
      return keys.map(([tree, key]) => at(tree, key))
    }
    expect(await support(GERMANY)).toEqual(Array(3).fill(['Support', 'We are happy to help']).flat())
    expect(await support(INDIA_REGION)).toEqual(Array(3).fill(['24×7 Support', 'Always here to help']).flat())
    expect(at(await messagesFor('business', GERMANY), 'business.about.support.body')).toBe('We are happy to help.')
  })

  it('the help page: its link to the complaints page, in the shop, the portal and while it loads', async () => {
    const link = async (region: typeof GERMANY) => {
      const [shop, portal] = [await messagesFor('storefront', region), await messagesFor('business', region)]
      return [at(shop, 'marketing.support.policies.grievance'), at(shop, 'storefront.skeleton.support.policies.grievance'), at(portal, 'business.support.policies.grievance')]
    }
    expect(await link(GERMANY)).toEqual(Array(3).fill('Complaints'))
    expect(await link(INDIA_REGION)).toEqual(Array(3).fill('Grievance Redressal'))
  })

  it("a mail: the phone code mail prints the number as typed, India's adds +91", async () => {
    const enterCode = async (region: typeof GERMANY) => {
      m.region.mockResolvedValue(region)
      const mail = await writeMail('email.phoneOtp', { locale: 'en', defaultLocale: 'en' })
      return mail.t.markup('enterCode', { phone: '0151 2345678', strong: chunks => `<strong>${chunks}</strong>` })
    }
    expect(await enterCode(GERMANY)).toBe('Enter this code to verify your mobile number <strong>0151 2345678</strong>.')
    expect(await enterCode(INDIA_REGION)).toBe('Enter this code to verify your mobile number <strong>+91 0151 2345678</strong>.')
  })
})

describe('the next-intl stand-in', () => {
  it("answers India's words until a test asks for a store abroad", async () => {
    const enterPincode = async () => (await getTranslations('storefront.siteProduct.preview'))('enterPincode')
    expect(await enterPincode()).toBe('Enter pincode')
    storeAbroad()
    try {
      expect(await enterPincode()).toBe('Enter postcode')
    } finally {
      storeAbroad(false)
    }
    expect(await enterPincode()).toBe('Enter pincode')
  })
})
