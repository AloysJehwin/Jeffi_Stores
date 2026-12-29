import { describe, it, expect } from 'vitest'
import { TAXONOMY_OPS, taxonomyColumns, taxonomyOp, taxonomyOpsFor } from '@admin/app/(admin)/admin/controls/_components/taxonomy-operations'

const op = (target: 'categories' | 'brands', key: string) => taxonomyOp(target, key)!

describe('taxonomy operations', () => {
  it('has each operation once, for the kinds it fits', () => {
    expect(new Set(TAXONOMY_OPS.map(o => o.key)).size).toBe(TAXONOMY_OPS.length)
    expect(taxonomyOp('categories', 'set_show_in_nav')?.column).toBe('show_in_nav')
    expect(taxonomyOp('brands', 'set_show_in_nav')).toBeUndefined()
    expect(taxonomyOp('categories', 'set_country_of_origin')).toBeUndefined()
    expect(taxonomyOp('brands', 'nope')).toBeUndefined()
  })

  it('leaves the India-only ones out abroad', () => {
    const india = taxonomyOpsFor('categories', true).map(o => o.key)
    const abroad = taxonomyOpsFor('categories', false).map(o => o.key)
    expect(india).toEqual(expect.arrayContaining(['set_default_gst_rate', 'set_default_hsn_code', 'set_cod_allowed']))
    expect(abroad).not.toEqual(expect.arrayContaining(['set_default_gst_rate']))
    expect(abroad).not.toContain('set_default_hsn_code')
    expect(abroad).not.toContain('set_cod_allowed')
    expect(taxonomyOpsFor('brands', false).map(o => o.key)).toContain('set_default_lead_time_days')
  })

  it('turns a switch into a boolean and refuses anything else', () => {
    expect(taxonomyColumns(op('brands', 'set_active'), 'brands', 'true')).toEqual({ is_active: true })
    expect(taxonomyColumns(op('brands', 'set_featured'), 'brands', false)).toEqual({ is_featured: false })
    expect(taxonomyColumns(op('brands', 'set_active'), 'brands', 'yes')).toBeNull()
    expect(taxonomyColumns(op('brands', 'set_active'), 'brands', '')).toBeNull()
  })

  it('keeps whole numbers in range; a clearable one clears on blank', () => {
    const days = op('categories', 'set_default_handling_days')
    expect(taxonomyColumns(days, 'categories', '3')).toEqual({ default_handling_days: 3 })
    expect(taxonomyColumns(days, 'categories', 61)).toBeNull()
    expect(taxonomyColumns(days, 'categories', '1.5')).toBeNull()
    expect(taxonomyColumns(days, 'categories', ' ')).toEqual({ default_handling_days: null })
    expect(taxonomyColumns(op('brands', 'set_display_order'), 'brands', '')).toBeNull()
    expect(taxonomyColumns(op('brands', 'set_display_order'), 'brands', '-1')).toBeNull()
  })

  it('takes only listed choices; a GST rate is stored as a number', () => {
    expect(taxonomyColumns(op('categories', 'set_listing_layout'), 'categories', 'table')).toEqual({ listing_layout: 'table' })
    expect(taxonomyColumns(op('categories', 'set_listing_layout'), 'categories', 'list')).toBeNull()
    expect(taxonomyColumns(op('categories', 'set_default_gst_rate'), 'categories', '18')).toEqual({ default_gst_rate: 18 })
    expect(taxonomyColumns(op('categories', 'set_default_gst_rate'), 'categories', '17')).toBeNull()
    expect(taxonomyColumns(op('categories', 'set_default_tax_class'), 'categories', '')).toEqual({ default_tax_class: null })
  })

  it('checks HSN codes, country codes and the three-way cash on delivery', () => {
    expect(taxonomyColumns(op('categories', 'set_default_hsn_code'), 'categories', '8467')).toEqual({ default_hsn_code: '8467' })
    expect(taxonomyColumns(op('categories', 'set_default_hsn_code'), 'categories', '8')).toBeNull()
    expect(taxonomyColumns(op('brands', 'set_country_of_origin'), 'brands', 'de')).toEqual({ country_of_origin: 'DE' })
    expect(taxonomyColumns(op('brands', 'set_country_of_origin'), 'brands', 'DEU')).toBeNull()
    const cod = op('categories', 'set_cod_allowed')
    expect(taxonomyColumns(cod, 'categories', 'false')).toEqual({ cod_allowed: false })
    expect(taxonomyColumns(cod, 'categories', 'inherit')).toEqual({ cod_allowed: null })
    expect(taxonomyColumns(cod, 'categories', '')).toBeNull()
  })

  it('writes a policy with its window; only a category may leave it to the store', () => {
    const returns = op('categories', 'set_returns')
    expect(taxonomyColumns(returns, 'categories', { allowed: 'true', days: '10' })).toEqual({ return_allowed: true, return_window_days: 10 })
    expect(taxonomyColumns(returns, 'categories', { allowed: 'true', days: 0 })).toBeNull()
    expect(taxonomyColumns(returns, 'categories', { allowed: 'false' })).toEqual({ return_allowed: false })
    expect(taxonomyColumns(returns, 'categories', { allowed: 'inherit' })).toEqual({ return_allowed: null, return_window_days: null })
    expect(taxonomyColumns(op('brands', 'set_replacement'), 'brands', { allowed: 'inherit' })).toBeNull()
    expect(taxonomyColumns(op('brands', 'set_replacement'), 'brands', { allowed: 'true', days: 7 })).toEqual({ replacement_allowed: true, replacement_window_days: 7 })
    expect(taxonomyColumns(returns, 'categories', 'true')).toBeNull()
  })
})
