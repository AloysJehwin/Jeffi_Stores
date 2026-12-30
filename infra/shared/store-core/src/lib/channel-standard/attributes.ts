// Canonical attributes: one key per meaning, read by every channel converter. Values are strings
// ("18 V", "yes"). Family values live in products.standard_attributes, unit values in the unit's
// `attributes`; a few are product columns already (`column`). `specs` are specification names a value
// can be read from while the store hasn't set it.

export type AttributeType = 'text' | 'number' | 'enum' | 'boolean' | 'measure'

export interface AttributeDef {
  key: string
  label: string
  type: AttributeType
  help: string
  options?: { value: string; label: string }[]
  units?: string[]
  /** A product column that holds it. */
  column?: string
  specs?: string[]
  /** SP-API attribute name, when it has a direct one. */
  amazon?: string
  /** Template headers that take it, for the auto-mapping of Flipkart, Myntra and AJIO sheets. */
  headers?: string[]
}

const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

export const COLOUR_FAMILIES = [
  'Black', 'White', 'Grey', 'Silver', 'Gold', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink',
  'Brown', 'Beige', 'Multicolour', 'Transparent',
] as const

export const ATTRIBUTES: AttributeDef[] = [
  { key: 'item_type_keyword', label: 'Item type', type: 'text', help: 'What the item is, in two or three words ("screwdriver set"). Marketplaces file it by this.', amazon: 'item_type_keyword', headers: ['item type', 'product type', 'type'] },
  { key: 'colour', label: 'Colour', type: 'text', column: 'color', help: 'The colour as the brand names it.', specs: ['Colour', 'Color'], amazon: 'color', headers: ['brand colour', 'colour', 'color'] },
  { key: 'colour_family', label: 'Colour family', type: 'enum', options: COLOUR_FAMILIES.map(c => ({ value: c, label: c })), help: 'The nearest standard colour. Myntra and AJIO filter by it.', headers: ['base colour', 'primary colour', 'colour family'] },
  { key: 'material', label: 'Material', type: 'text', column: 'material', help: 'Main material ("Chrome vanadium steel").', specs: ['Material', 'Body Material', 'Construction'], amazon: 'material', headers: ['material', 'fabric', 'body material'] },
  { key: 'finish', label: 'Finish', type: 'text', column: 'finish', help: 'Surface finish ("Zinc plated").', specs: ['Finish', 'Coating'], amazon: 'finish_type', headers: ['finish', 'finish type'] },
  { key: 'model_number', label: 'Model number', type: 'text', column: 'model_number', help: 'The maker\'s model number.', specs: ['Model', 'Model Number'], amazon: 'model_number', headers: ['model number', 'model name', 'model id'] },
  { key: 'number_of_pieces', label: 'Number of pieces', type: 'number', help: 'Pieces in one sellable unit (a 12-piece set is 12).', specs: ['Pieces', 'No. of Pieces', 'Number of Pieces'], amazon: 'number_of_pieces', headers: ['number of pieces', 'no of pieces', 'pieces'] },
  { key: 'included_components', label: 'In the box', type: 'text', column: 'in_the_box', help: 'Everything in the box, comma separated.', specs: ['In the Box', 'Includes'], amazon: 'included_components', headers: ['sales package', 'in the box', 'package contents'] },
  { key: 'power_source', label: 'Power source', type: 'enum', options: [
    { value: 'corded_electric', label: 'Corded electric' },
    { value: 'battery', label: 'Battery (cordless)' },
    { value: 'manual', label: 'Manual' },
    { value: 'pneumatic', label: 'Air (pneumatic)' },
    { value: 'hydraulic', label: 'Hydraulic' },
    { value: 'fuel', label: 'Petrol or diesel' },
    { value: 'solar', label: 'Solar' },
  ], help: 'How it is powered. Power tools must say so on Amazon and Flipkart.', specs: ['Power Source'], amazon: 'power_source_type', headers: ['power source', 'power type'] },
  { key: 'voltage', label: 'Voltage', type: 'measure', units: ['V'], help: 'Rated voltage ("18 V", "230 V").', specs: ['Voltage', 'Rated Voltage'], amazon: 'voltage', headers: ['voltage', 'rated voltage'] },
  { key: 'wattage', label: 'Power', type: 'measure', units: ['W', 'kW', 'hp'], help: 'Rated input power ("750 W").', specs: ['Power', 'Wattage', 'Input Power', 'Rated Power'], amazon: 'wattage', headers: ['wattage', 'power', 'power consumption'] },
  { key: 'speed_rpm', label: 'No-load speed (rpm)', type: 'number', help: 'Top speed with no load, in revolutions per minute.', specs: ['No Load Speed', 'Speed', 'RPM'], amazon: 'maximum_rotational_speed', headers: ['speed', 'rpm', 'no load speed'] },
  { key: 'batteries_required', label: 'Needs batteries', type: 'boolean', options: yesNo, help: 'Whether it runs on batteries at all. Amazon asks this of every listing.', amazon: 'batteries_required', headers: ['batteries required'] },
  { key: 'batteries_included', label: 'Batteries in the box', type: 'boolean', options: yesNo, help: 'Whether the batteries come with it.', amazon: 'batteries_included', headers: ['batteries included', 'battery included'] },
  { key: 'battery_type', label: 'Battery type', type: 'enum', options: [
    { value: 'lithium_ion', label: 'Lithium-ion' },
    { value: 'nimh', label: 'NiMH' },
    { value: 'nicd', label: 'NiCd' },
    { value: 'alkaline', label: 'Alkaline' },
    { value: 'lead_acid', label: 'Lead acid' },
  ], help: 'Cell chemistry. Lithium batteries are dangerous goods for shipping.', specs: ['Battery Type', 'Battery'], amazon: 'battery', headers: ['battery type'] },
  { key: 'handle_material', label: 'Handle material', type: 'text', help: 'What the grip is made of.', specs: ['Handle', 'Handle Material', 'Grip'], amazon: 'handle_material', headers: ['handle material'] },
  { key: 'head_type', label: 'Head or tip type', type: 'text', help: 'Tip or head ("Phillips PH2", "Hex").', specs: ['Tip', 'Tip Type', 'Head Type', 'Drive'], amazon: 'head_style', headers: ['tip type', 'head type', 'head style'] },
  { key: 'measuring_range', label: 'Measuring range', type: 'text', help: 'From and to, with units ("0-150 mm").', specs: ['Range', 'Measuring Range', 'Size Range'], amazon: 'measurement_range', headers: ['measuring range', 'range'] },
  { key: 'accuracy', label: 'Accuracy', type: 'text', help: 'Resolution or accuracy ("0.02 mm").', specs: ['Accuracy', 'Least Count', 'Resolution'], amazon: 'accuracy', headers: ['accuracy', 'least count'] },
  { key: 'measurement_system', label: 'Measurement system', type: 'enum', options: [
    { value: 'metric', label: 'Metric' },
    { value: 'imperial', label: 'Imperial' },
    { value: 'both', label: 'Metric and imperial' },
  ], help: 'Which scale it reads in.', amazon: 'measurement_system', headers: ['measurement system'] },
  { key: 'thread_type', label: 'Thread', type: 'text', help: 'Thread standard and pitch ("Metric coarse, M10 x 1.5").', specs: ['Thread', 'Thread Type'], amazon: 'thread_type', headers: ['thread type', 'thread'] },
  { key: 'grade', label: 'Grade', type: 'text', help: 'Strength grade or class ("8.8", "SS 304").', specs: ['Grade', 'Class'], amazon: 'grade_rating', headers: ['grade'] },
  { key: 'end_connection', label: 'End connection', type: 'text', help: 'How it joins the line ("Flanged", "Screwed BSP").', specs: ['End Connection', 'Ends'], amazon: 'connector_type', headers: ['end connection', 'connection type'] },
  { key: 'pressure_rating', label: 'Pressure rating', type: 'text', help: 'Rated pressure ("PN16", "Class 150").', specs: ['Pressure Rating', 'Test Pressure', 'Pressure Class'], amazon: 'maximum_pressure', headers: ['pressure rating', 'max pressure'] },
  { key: 'special_feature', label: 'Special feature', type: 'text', help: 'One thing that sets it apart ("Magnetic tip").', specs: ['Features', 'Special Feature'], amazon: 'special_feature', headers: ['special feature', 'key features'] },
  { key: 'usage', label: 'Suitable for', type: 'text', help: 'What or who it is for ("Electricians").', specs: ['Suitable For', 'Application', 'Ideal For'], amazon: 'specific_uses_for_product', headers: ['suitable for', 'ideal for', 'usage'] },
  { key: 'gender', label: 'Gender', type: 'enum', column: 'target_gender', options: [
    { value: 'men', label: 'Men' },
    { value: 'women', label: 'Women' },
    { value: 'boys', label: 'Boys' },
    { value: 'girls', label: 'Girls' },
    { value: 'unisex', label: 'Unisex' },
  ], help: 'Who it is made for. Fashion listings need it.', amazon: 'target_gender', headers: ['gender', 'ideal for', 'target gender'] },
  { key: 'fabric', label: 'Fabric', type: 'text', help: 'Fabric and blend ("Cotton 100%").', specs: ['Fabric'], amazon: 'fabric_type', headers: ['fabric', 'fabric type'] },
  { key: 'fit', label: 'Fit', type: 'enum', options: [
    { value: 'regular', label: 'Regular' },
    { value: 'slim', label: 'Slim' },
    { value: 'relaxed', label: 'Relaxed' },
    { value: 'oversized', label: 'Oversized' },
  ], help: 'How it fits.', amazon: 'fit_type', headers: ['fit'] },
  { key: 'pattern', label: 'Pattern', type: 'text', help: 'Print or pattern ("Solid", "Striped").', specs: ['Pattern'], amazon: 'pattern', headers: ['pattern', 'print or pattern type'] },
  { key: 'occasion', label: 'Occasion', type: 'text', help: 'When it is worn ("Casual").', amazon: 'occasion_type', headers: ['occasion'] },
]

export const ATTRIBUTE_BY_KEY: Record<string, AttributeDef> = Object.fromEntries(ATTRIBUTES.map(a => [a.key, a]))

/** Keys a product may store in standard_attributes (column-backed ones stay in their columns). */
export const STORED_KEYS = new Set(ATTRIBUTES.filter(a => !a.column).map(a => a.key))

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** A value as stored: trimmed, enums by their value, yes/no lower case. Null when it can't be one. */
export function normaliseValue(def: AttributeDef, raw: unknown): string | null {
  if (raw == null) return null
  const s = String(raw).trim()
  if (!s) return null
  if (def.type === 'boolean') {
    const b = norm(s)
    if (['yes', 'y', 'true', '1'].includes(b)) return 'yes'
    if (['no', 'n', 'false', '0'].includes(b)) return 'no'
    return null
  }
  if (def.type === 'enum') {
    const hit = def.options?.find(o => norm(o.value) === norm(s) || norm(o.label) === norm(s))
    return hit?.value ?? null
  }
  if (def.type === 'number') {
    const n = Number(s.replace(/[^\d.]/g, ''))
    return Number.isFinite(n) && n > 0 ? String(n) : null
  }
  return s.slice(0, 500)
}

/** Only registry keys with valid values, for saving standard_attributes. */
export function cleanStandardAttributes(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const def = ATTRIBUTE_BY_KEY[k]
    if (!def || !STORED_KEYS.has(k)) continue
    const val = normaliseValue(def, v)
    if (val != null) out[k] = val
  }
  return out
}

/** A value from free-text specifications ({ "Material": "Steel" }) by the attribute's spec names. */
export function fromSpecs(def: AttributeDef, specs: Record<string, unknown> | null | undefined): string | null {
  if (!def.specs?.length || !specs || typeof specs !== 'object') return null
  const names = new Set(def.specs.map(norm))
  for (const [k, v] of Object.entries(specs)) {
    if (!names.has(norm(k)) || v == null || typeof v === 'object') continue
    const val = normaliseValue(def, v)
    if (val) return val
  }
  return null
}
