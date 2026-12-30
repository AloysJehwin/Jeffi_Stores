import { describe, it, expect, beforeAll } from 'vitest'
import { getTranslations } from 'next-intl/server'
import core from '../../../../infra/shared/i18n/messages/en/admin.core.json'
import { taxonomyOp } from '@admin/app/(admin)/admin/controls/_components/taxonomy-operations'
import { taxonomyOptionLabel, taxonomyValueWords } from '@admin/app/(admin)/admin/controls/_components/taxonomy-words'

let t: any
let tc: any
beforeAll(async () => {
  t = await getTranslations('admin.core')
  tc = await getTranslations('common')
})

describe('taxonomy words', () => {
  it('names the choices of a list operation', () => {
    expect(taxonomyOptionLabel(t, taxonomyOp('categories', 'set_default_gst_rate')!, '18')).toBe('18%')
    expect(taxonomyOptionLabel(t, taxonomyOp('categories', 'set_listing_layout')!, 'table')).toBe('Table')
    expect(taxonomyOptionLabel(t, taxonomyOp('categories', 'set_default_shipping_class')!, 'cold_chain')).toBe('Cold chain')
    expect(taxonomyOptionLabel(t, taxonomyOp('categories', 'set_default_tax_class')!, 'standard')).toBe(core.controls.options.set_tax_class.standard)
  })

  it('says what a change set, as History shows it', () => {
    expect(taxonomyValueWords(t, tc, 'brands', 'set_active', 'false')).toBe('Inactive')
    expect(taxonomyValueWords(t, tc, 'brands', 'set_featured', 'true')).toBe('Yes')
    expect(taxonomyValueWords(t, tc, 'categories', 'set_returns', { allowed: 'true', days: 10 })).toBe('Allowed, 10 days')
    expect(taxonomyValueWords(t, tc, 'categories', 'set_returns', { allowed: 'inherit' })).toBe('Store default')
    expect(taxonomyValueWords(t, tc, 'brands', 'set_replacement', { allowed: 'false' })).toBe('Not allowed')
    expect(taxonomyValueWords(t, tc, 'categories', 'set_cod_allowed', 'inherit')).toBe('Store default')
    expect(taxonomyValueWords(t, tc, 'categories', 'set_default_handling_days', '')).toBe(core.controls.history.cleared)
    expect(taxonomyValueWords(t, tc, 'brands', 'set_display_order', '4')).toBe('4')
    expect(taxonomyValueWords(t, tc, 'brands', 'set_country_of_origin', 'DE')).toBe('DE')
  })

  it('has no words for an operation it does not know', () => {
    expect(taxonomyValueWords(t, tc, 'brands', 'set_show_in_nav', 'true')).toBeNull()
    expect(taxonomyValueWords(t, tc, 'brands', 'set_display_order', '')).toBeNull()
  })
})
