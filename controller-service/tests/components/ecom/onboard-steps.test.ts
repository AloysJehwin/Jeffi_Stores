import { describe, it, expect } from 'vitest'
import { getTranslator } from '@jeffi/i18n/load'
import { WIZARD_STEPS, localizeSteps, statusSteps } from '@controller/app/(ecom)/ecom/onboard/steps'

const INDIAN = /GST|PAN\b|licen[cs]e/i

describe('the sign-up steps in the rail', () => {
  it('names no GST, PAN or payout account to a business outside India, in the same order', async () => {
    const t = (await getTranslator('en', 'controller.ecom')) as unknown as (key: string) => string
    const home = localizeSteps(statusSteps(true), t)
    const abroad = localizeSteps(statusSteps(false), t, true)
    expect(abroad.map(s => s.icon)).toEqual([...WIZARD_STEPS.map(s => s.icon), 'setup'])
    expect(home.map(s => s.label)).toEqual(expect.arrayContaining(['GST', 'Payment']))
    const said = abroad.filter(s => s.icon !== 'store').map(s => `${s.label} ${s.desc}`)
    expect(said.filter(s => INDIAN.test(s))).toEqual([])
  })
})
