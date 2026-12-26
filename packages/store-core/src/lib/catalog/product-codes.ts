// The words of a product's stored codes, as the product form offers them (admin.commerce.productForm.*).

/** package_type → productForm.packageTypes.<key> */
export const PACKAGE_TYPE_KEYS: Record<string, string> = {
  flat_poly_auto: 'flatPolyAuto',
  flat_poly_s: 'flatPolyS',
  flat_poly_m: 'flatPolyM',
  flat_poly_l: 'flatPolyL',
  flat_poly_xl: 'flatPolyXl',
  drill_bit_tube: 'drillBitTube',
  drill_bit_set_case: 'drillBitSetCase',
  corrugated_box: 'corrugatedBox',
  long_tube: 'longTube',
}

/** condition → productForm.lifecycle.<key> */
export const CONDITION_KEYS: Record<string, string> = { new: 'new', refurbished: 'refurbished', used: 'used', open_box: 'openBox' }

/** shipping_class → productForm.logistics.<key> */
export const SHIPPING_CLASS_KEYS: Record<string, string> = { standard: 'standard', express: 'express', freight: 'freight', cold_chain: 'coldChain' }
