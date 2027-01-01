// The bulk operations the Controls screen offers. Words come from admin.core.controls:
// ops.<key>, groups.<group>, options.<key>.<value>, hints.<key>.

export type OpKey =
  | 'inflate_price'
  | 'set_discount'
  | 'set_mrp_ex_gst'
  | 'set_stock_sync'
  | 'set_stock_status'
  | 'set_low_stock_threshold'
  | 'set_category'
  | 'set_brand'
  | 'set_tax_class'
  | 'set_condition'
  | 'set_shipping_class'
  | 'set_handling_days'
  | 'set_warranty_months'
  | 'set_warranty_type'
  | 'set_target_gender'
  | 'set_grade'
  | 'set_moq'
  | 'set_replacement_policy'
  | 'set_declarations'
  | 'set_package'
  | 'set_made_by_us'
  | 'set_extra_delivery_days'
  | 'set_lead_time_days'
  | 'set_return_window_days'
  | 'set_cod_allowed'
  | 'set_fragile'
  | 'set_hazardous'
  | 'set_flammable'
  | 'set_oversized'
  | 'set_hsn_code'
  | 'set_gst_percentage'
  | 'set_country_of_origin'
  | 'set_featured'
  | 'set_searchable'
  | 'set_active'
  | 'set_launch_date'
  | 'set_discontinue_date'
  | 'set_selling_unit'
  | 'set_images'

export interface OpDef {
  key: OpKey
  group: 'pricing' | 'inventory' | 'attributes' | 'logistics' | 'tax' | 'visibility' | 'media'
  /** custom, images and panel operations draw their inputs below the operation row. */
  inputType: 'number' | 'text' | 'date' | 'select' | 'category' | 'brand' | 'gst' | 'custom' | 'images' | 'panel'
  /** Shown as "e.g. <example>". */
  example?: string
  placeholder?: string
  options?: string[]
  /** 'currency' shows the store's currency sign. */
  unit?: '%' | 'currency' | 'days' | 'months'
  danger?: boolean
  /** A blank value (or the "none" choice) clears the field. */
  clearable?: boolean
  hint?: boolean
}

const YES_NO = ['true', 'false']

export const OPERATIONS: OpDef[] = [
  { key: 'inflate_price', group: 'pricing', inputType: 'number', example: '10', unit: '%' },
  { key: 'set_discount', group: 'pricing', inputType: 'number', placeholder: '0–100', unit: '%' },
  { key: 'set_mrp_ex_gst', group: 'pricing', inputType: 'number', example: '250.00', unit: 'currency' },
  { key: 'set_made_by_us', group: 'inventory', inputType: 'select', options: YES_NO, hint: true },
  { key: 'set_stock_sync', group: 'inventory', inputType: 'panel' },
  { key: 'set_stock_status', group: 'inventory', inputType: 'panel' },
  { key: 'set_low_stock_threshold', group: 'inventory', inputType: 'number', example: '5', clearable: true, hint: true },
  { key: 'set_category', group: 'attributes', inputType: 'category' },
  { key: 'set_brand', group: 'attributes', inputType: 'brand', clearable: true },
  { key: 'set_tax_class', group: 'attributes', inputType: 'select', options: ['standard', 'reduced', 'zero', 'exempt'] },
  { key: 'set_condition', group: 'attributes', inputType: 'select', options: ['new', 'used', 'refurbished'] },
  { key: 'set_shipping_class', group: 'attributes', inputType: 'select', options: ['standard', 'express', 'freight'] },
  { key: 'set_handling_days', group: 'logistics', inputType: 'number', example: '0', unit: 'days' },
  { key: 'set_warranty_months', group: 'logistics', inputType: 'number', example: '12', unit: 'months' },
  { key: 'set_warranty_type', group: 'logistics', inputType: 'select', options: ['manufacturer', 'seller', 'none'], clearable: true },
  { key: 'set_target_gender', group: 'attributes', inputType: 'select', options: ['unisex', 'male', 'female'] },
  { key: 'set_grade', group: 'attributes', inputType: 'text', example: '8.8, 304, M2 HSS' },
  { key: 'set_moq', group: 'attributes', inputType: 'number', example: '10', clearable: true, hint: true },
  { key: 'set_replacement_policy', group: 'attributes', inputType: 'text', clearable: true },
  { key: 'set_declarations', group: 'attributes', inputType: 'panel' },
  { key: 'set_package', group: 'logistics', inputType: 'panel' },
  { key: 'set_extra_delivery_days', group: 'logistics', inputType: 'number', example: '2', unit: 'days' },
  { key: 'set_lead_time_days', group: 'logistics', inputType: 'number', example: '3', unit: 'days', clearable: true },
  { key: 'set_return_window_days', group: 'logistics', inputType: 'number', example: '7', unit: 'days', clearable: true, hint: true },
  { key: 'set_cod_allowed', group: 'logistics', inputType: 'select', options: YES_NO },
  { key: 'set_fragile', group: 'logistics', inputType: 'select', options: YES_NO },
  { key: 'set_hazardous', group: 'logistics', inputType: 'select', options: YES_NO },
  { key: 'set_flammable', group: 'logistics', inputType: 'select', options: YES_NO },
  { key: 'set_oversized', group: 'logistics', inputType: 'select', options: YES_NO },
  { key: 'set_hsn_code', group: 'tax', inputType: 'text', example: '73181500' },
  { key: 'set_gst_percentage', group: 'tax', inputType: 'gst', unit: '%', hint: true },
  { key: 'set_country_of_origin', group: 'tax', inputType: 'text', example: 'IN' },
  { key: 'set_featured', group: 'visibility', inputType: 'select', options: YES_NO },
  { key: 'set_searchable', group: 'visibility', inputType: 'select', options: YES_NO },
  { key: 'set_active', group: 'visibility', inputType: 'select', danger: true, options: YES_NO },
  { key: 'set_launch_date', group: 'visibility', inputType: 'date', clearable: true },
  { key: 'set_discontinue_date', group: 'visibility', inputType: 'date', clearable: true },
  { key: 'set_selling_unit', group: 'attributes', inputType: 'custom' },
  { key: 'set_images', group: 'media', inputType: 'images', danger: true },
]

// Outside India every product has a 0% rate and an ex-GST price equal to the entered one (a database rule), so a GST
// rate would add tax to every price, and HSN codes and ex-GST MRPs mean nothing there. Cash on delivery is India's
// alone (codEnabled is an India-only switch). The route refuses them too.
export const INDIA_ONLY_OPS: readonly OpKey[] = ['set_mrp_ex_gst', 'set_hsn_code', 'set_gst_percentage', 'set_cod_allowed']

/** The operations a store can use: all of them in India. */
export function operationsFor(india: boolean): OpDef[] {
  return india ? OPERATIONS : OPERATIONS.filter(op => !INDIA_ONLY_OPS.includes(op.key))
}
