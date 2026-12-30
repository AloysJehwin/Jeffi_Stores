import type { ProductKind, StandardChannel } from './types'

// Product kinds: what a category sells, and the attributes each channel wants for it. Generic for every
// store; a category is mapped to a kind by its name unless its Conversions rule names one.

export interface KindSpec {
  label: string
  /** Missing blocks the channel. */
  requires: Partial<Record<StandardChannel, string[]>>
  /** Missing is a warning. */
  recommends: string[]
  /** Required only when another attribute has a value. */
  when?: { key: string; is: string; requires: string[]; channels: StandardChannel[] }[]
}

const MARKETS: StandardChannel[] = ['amazon', 'flipkart']

export const KINDS: Record<ProductKind, KindSpec> = {
  power_tool: {
    label: 'Power tools',
    requires: { amazon: ['power_source', 'voltage', 'batteries_required', 'included_components'], flipkart: ['power_source', 'voltage', 'model_number'] },
    recommends: ['wattage', 'speed_rpm', 'material', 'special_feature', 'item_type_keyword'],
    when: [
      { key: 'power_source', is: 'battery', requires: ['battery_type', 'batteries_included'], channels: MARKETS },
      { key: 'power_source', is: 'corded_electric', requires: ['wattage'], channels: MARKETS },
    ],
  },
  hand_tool: {
    label: 'Hand tools',
    requires: { amazon: ['material', 'included_components'], flipkart: ['material'] },
    recommends: ['number_of_pieces', 'handle_material', 'head_type', 'finish', 'model_number', 'item_type_keyword'],
  },
  fastener: {
    label: 'Fasteners',
    requires: { amazon: ['material'], flipkart: ['material'] },
    recommends: ['finish', 'grade', 'thread_type', 'number_of_pieces', 'item_type_keyword'],
  },
  measuring_tool: {
    label: 'Measuring tools',
    requires: { amazon: ['measuring_range', 'measurement_system', 'batteries_required'], flipkart: ['measuring_range'] },
    recommends: ['accuracy', 'material', 'model_number', 'item_type_keyword'],
  },
  valve_fitting: {
    label: 'Valves and fittings',
    requires: { amazon: ['material'], flipkart: ['material'] },
    recommends: ['end_connection', 'pressure_rating', 'thread_type', 'item_type_keyword'],
  },
  electrical: {
    label: 'Electrical',
    requires: { amazon: ['material'], flipkart: ['material'] },
    recommends: ['voltage', 'colour', 'item_type_keyword'],
  },
  bearing_belt: {
    label: 'Bearings and belts',
    requires: { flipkart: ['material'] },
    recommends: ['material', 'model_number', 'item_type_keyword'],
  },
  apparel: {
    label: 'Clothing',
    requires: {
      amazon: ['colour', 'gender', 'fabric'],
      flipkart: ['colour', 'gender', 'fabric', 'pattern'],
      myntra: ['colour', 'colour_family', 'gender', 'fabric', 'pattern', 'fit'],
      ajio: ['colour', 'colour_family', 'gender', 'fabric'],
    },
    recommends: ['occasion', 'fit', 'item_type_keyword'],
  },
  footwear: {
    label: 'Footwear',
    requires: {
      amazon: ['colour', 'gender', 'material'],
      flipkart: ['colour', 'gender', 'material'],
      myntra: ['colour', 'colour_family', 'gender', 'material'],
      ajio: ['colour', 'colour_family', 'gender', 'material'],
    },
    recommends: ['occasion', 'pattern', 'item_type_keyword'],
  },
  general: {
    label: 'General',
    requires: {},
    recommends: ['material', 'colour', 'item_type_keyword'],
  },
}

export const PRODUCT_KINDS = Object.keys(KINDS) as ProductKind[]
export const isProductKind = (k: unknown): k is ProductKind => typeof k === 'string' && Object.prototype.hasOwnProperty.call(KINDS, k)

// Nearest category name first; the first rule that matches any name wins.
const NAME_RULES: [RegExp, ProductKind][] = [
  [/power tool|drill(?!.*bit)|grinder|saw\b|jigsaw|blower|hammer drill|impact (?:driver|wrench)|heat gun|polisher|router|planer|cordless|rotary|sander|cutter machine|demolition/i, 'power_tool'],
  [/screw ?drivers?|nut ?(?:drivers?|spinners?)|spanner|wrench|plier|bolt cutter/i, 'hand_tool'],
  [/screws?\b|bolts?\b|nuts?\b|washers?|rivets?|anchors?|threaded rod|fasteners?|studs?\b|pins?\b/i, 'fastener'],
  [/gauge|caliper|calliper|micrometer|measur|level|scale|tape|square|meter\b|tester/i, 'measuring_tool'],
  [/valve|strainer|fitting|flange|pipe|coupling|elbow|tee\b|union|nipple|steam trap/i, 'valve_fitting'],
  [/bearing|bush|belt|pulley|chain|sprocket/i, 'bearing_belt'],
  [/lug|terminal|cable|wire|switch|electrical|crimp(?:ing)? terminal|connector/i, 'electrical'],
  [/shoe|footwear|sandal|slipper|boot/i, 'footwear'],
  [/shirt|tee|t-shirt|kurta|dress|jeans|trouser|apparel|clothing|jacket|saree|top\b|wear\b/i, 'apparel'],
  [/tool|spanner|wrench|plier|screwdriver|screw driver|hammer|socket|chisel|file\b|crimp|hacksaw|punch|clamp|vice|allen|key\b|bit\b|drill bit/i, 'hand_tool'],
]

/** The kind a category path means; `general` when no name says. */
export function kindFromCategories(path: string[]): ProductKind {
  for (const name of [...path].reverse()) for (const [re, kind] of NAME_RULES) if (re.test(name)) return kind
  return 'general'
}

/** Required attribute keys for a channel, given the family's values (for the conditional ones). */
export function requiredKeys(kind: ProductKind, channel: StandardChannel, values: Record<string, string>): string[] {
  const spec = KINDS[kind]
  const out = new Set(spec.requires[channel] ?? [])
  for (const w of spec.when ?? []) if (w.channels.includes(channel) && values[w.key] === w.is) for (const k of w.requires) out.add(k)
  return [...out]
}
