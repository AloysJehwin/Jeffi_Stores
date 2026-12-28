// Custom dashboards: the widget, layout and query shapes shared by the browser and the server.
// Plain types and small helpers only; the catalog's SQL lives in ./catalog (server).

/** 'money' is the store's own; 'charge' is what Jeffi charges it, in rupees in every country. */
export type Format = 'money' | 'charge' | 'count' | 'pct' | 'number' | 'days' | 'hours' | 'rating'

export type WidgetType = 'tile' | 'number' | 'line' | 'bar' | 'area' | 'hbar' | 'pie' | 'donut' | 'funnel' | 'table' | 'progress' | 'gauge' | 'combo' | 'multi' | 'heat' | 'map'

export const WIDGET_TYPES: WidgetType[] = ['tile', 'number', 'line', 'area', 'bar', 'combo', 'multi', 'hbar', 'pie', 'donut', 'funnel', 'table', 'progress', 'gauge', 'heat', 'map']

/** Over time: one bucket per grain step. 'weekday' and 'hour_of_day' fold the range onto a week or a day, 'weekday_hour' onto
 * the hours of a week (a heat map's cells, keyed 'weekday-hour'). */
export type Grain = 'auto' | 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year' | 'weekday' | 'hour_of_day' | 'weekday_hour'

export const GRAINS: Grain[] = ['auto', 'hour', 'day', 'week', 'month', 'quarter', 'year', 'weekday', 'hour_of_day', 'weekday_hour']
/** The steps one picks for a chart over time; the heat map sets its own. */
export const PICK_GRAINS = GRAINS.filter((g) => g !== 'weekday_hour')

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last_month' | '90d' | 'quarter' | 'fy' | '12m'

/** 'page': the page's or dashboard's own period. */
export type RangeSpec = { kind: 'page' } | { kind: 'preset'; preset: RangePreset } | { kind: 'custom'; from: string; to: string }

export type Compare = 'none' | 'previous' | 'year'

export type FilterOp = 'is' | 'is_not' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains'

export interface FilterSpec {
  dim: string
  op: FilterOp
  values: string[]
  /** Only for this cube's data: a list's filter means its own field (a return's status is no order's). */
  cube?: string
}

export interface SeriesSpec {
  measure: string
  label?: string
  color?: string
  filters?: FilterSpec[]
}

/** The value takes the colour of the first rule that holds. */
export interface AlertRule {
  op: 'lt' | 'gt'
  value: number
  tone: AlertTone
  /** A message in the panel when the value comes to meet the rule. */
  notify?: true
}
export type AlertTone = 'red' | 'amber' | 'green'
export const ALERT_TONES: AlertTone[] = ['red', 'amber', 'green']

/** How a card writes its numbers; absent: whole numbers in full, as the page does. */
export interface NumberLook {
  short?: true
  decimals?: 0 | 1 | 2
}

/** Parts of a card switched off (or, for the small line, on). */
export interface ShowParts {
  delta?: false
  sub?: false
  icon?: false
  spark?: true
}

/** The change as an amount, or the earlier value itself; absent: per cent. */
export type DeltaAs = 'abs' | 'value'

/** Icons a card may carry (widgets/card-icons draws them). */
export const CARD_ICONS = [
  'cart', 'bag', 'box', 'boxes', 'truck', 'returns', 'users', 'user', 'wallet', 'card', 'receipt', 'percent', 'tag', 'gift',
  'trend', 'bars', 'pie', 'target', 'star', 'heart', 'clock', 'calendar', 'bell', 'alert', 'check', 'eye', 'pointer', 'megaphone',
  'mail', 'message', 'phone', 'globe', 'pin', 'store', 'bolt', 'spark',
] as const
export type CardIcon = (typeof CARD_ICONS)[number]

/** Quarters of a wide screen (1-4), or thirds (the two sides of a SplitRow); phones reflow. */
export type CardWidth = 1 | 2 | 3 | 4 | 't1' | 't2'

export interface WidgetConfig {
  /** Unique in its layout. */
  id: string
  /** A page default this widget shows (WidgetArea items); its own config fields below are then overrides. */
  builtin?: string
  type: WidgetType
  w: CardWidth
  /** Height steps for charts and tables (1-3). */
  h: 1 | 2 | 3
  title?: string
  sub?: string
  color?: string
  series?: SeriesSpec[]
  dim?: string
  grain?: Grain
  range?: RangeSpec
  compare?: Compare
  filters?: FilterSpec[]
  target?: number
  limit?: number
  /** Stacked series per dimension value on a time chart. */
  split?: boolean
  /** A page default's further values from the catalog, under the page's own. */
  extras?: SeriesSpec[]
  alerts?: AlertRule[]
  num?: NumberLook
  /** Size of the value; absent: medium. */
  size?: 's' | 'l'
  show?: ShowParts
  deltaAs?: DeltaAs
  /** The card's background takes its colour, softly. */
  tint?: true
  icon?: CardIcon
  /** Shown on an info mark. */
  note?: string
  /** An admin page a click on the card opens ('/admin/orders?tab=list'). */
  link?: string
  /** Bars of several values or of a split: on top of each other, or side by side (absent: by what they are). */
  stack?: 'stack' | 'group'
  /** Each step as the running total, the average of the last few steps, or its share of the whole. */
  calc?: Calc
  /** One more slice for everything past the top ones (values that add up only). */
  others?: true
  /** The first value worked out with the second: per, as a share of, less, plus. */
  derive?: Derive
  /** Values written on the marks. */
  labels?: true
  /** The key to the colours, which a card of several values shows (false: hidden). */
  legend?: false
}

export type Calc = 'cum' | 'avg' | 'share'
export const CALCS: Calc[] = ['cum', 'avg', 'share']
export type Derive = 'div' | 'pct' | 'sub' | 'add'
export const DERIVES: Derive[] = ['div', 'pct', 'sub', 'add']

export interface AreaLayout {
  v: 1
  widgets: WidgetConfig[]
  /** The page's own cards when this was saved: one a release adds later is in neither list, so it still shows. */
  seen?: string[]
  /** The admin page the area is on, for a message about one of its cards. */
  page?: string
}

export interface DashboardSettings {
  range: RangeSpec
  compare: Compare
  filters: FilterSpec[]
}

export type DashboardAccess = 'none' | 'view' | 'edit'

export interface DashboardDoc {
  id: string
  name: string
  description: string
  layout: AreaLayout
  settings: DashboardSettings
  templateKey: string | null
  teamAccess: DashboardAccess
  ownerId: string
  ownerName: string | null
  mine: boolean
  canEdit: boolean
  updatedAt: string
  /** A board of this page area's cards rather than a dashboard of the Analytics page. */
  area?: string
}

/** One query the server runs for a widget: every series, over one range, optionally against a comparison. */
export interface WidgetQuery {
  series: SeriesSpec[]
  dim?: string
  /** Bucket over time; absent: totals (or per dim value). */
  grain?: Grain
  from: string
  to: string
  compare?: Compare
  filters?: FilterSpec[]
  limit?: number
  split?: boolean
}

export interface ResultSeries {
  key: string
  measure: string
  label: string
  format: Format
  better: 'up' | 'down'
  /** Total over the range (or the value now, for a snapshot measure). */
  total: number | null
  compareTotal: number | null
  /** By bucket (time) or by dimension value, aligned with result.labels. */
  values: (number | null)[]
  compareValues?: (number | null)[]
}

export interface WidgetResult {
  /** Bucket starts (ISO dates / hours) or dimension values. */
  labels: string[]
  /** Display names for dimension values when they differ from the key (product names, etc.). */
  names?: Record<string, string>
  kind: 'total' | 'time' | 'dim'
  grain?: Exclude<Grain, 'auto'>
  series: ResultSeries[]
  /** Split by a field: each step's whole, the groups past the top ones too, which a share of the step is of. */
  wholes?: (number | null)[]
  /** The money's currency when all of it is one source's own (an ads account's); the store's when not given. */
  currency?: string
  from: string
  to: string
  compareFrom?: string
  compareTo?: string
}

/** Browser view of the catalog: what the caller may use, without SQL. */
export interface CatalogMeasureMeta {
  id: string
  cube: string
  group: string
  format: Format
  better: 'up' | 'down'
  snapshot: boolean
  /** Parts of it add up to the whole (a sum or a count), so the rest past the top ones is one more part. */
  adds?: true
  /** Kept by the day, without the hour: no steps of hours, no heat map of a week's hours. */
  daily?: true
}

export interface CatalogDimMeta {
  id: string
  kind: 'enum' | 'text' | 'bool' | 'number' | 'date'
  /** i18n key under admin.analytics.dims. */
  label: string
  values?: string[]
  /** The values are places that can be drawn on a map. */
  geo?: 'state'
}

export interface CatalogCubeMeta {
  id: string
  dims: CatalogDimMeta[]
}

export interface CatalogMeta {
  groups: string[]
  measures: CatalogMeasureMeta[]
  cubes: CatalogCubeMeta[]
}

export const MAX_WIDGETS = 40
export const MAX_SERIES = 6
/** A KPI card: its main value and up to three more under it. */
export const MAX_TILE_SERIES = 4
export const MAX_EXTRAS = 3
export const MAX_ALERTS = 3
export const MAX_FILTERS = 8
export const MAX_LIMIT = 50
export const DEFAULT_LIMIT = 10
/** The widest bucket count a time chart asks for; a finer grain over a long range falls back to a coarser one. */
export const MAX_BUCKETS = 400

export const isTimeChart = (t: WidgetType) => t === 'line' || t === 'area' || t === 'bar' || t === 'combo' || t === 'multi'
export const isDimChart = (t: WidgetType) => t === 'hbar' || t === 'pie' || t === 'donut' || t === 'map'
/** Kinds that can show a value worked out from the first two. */
export const DERIVED_TYPES = new Set<WidgetType>(['tile', 'number', 'progress', 'gauge', 'table', 'line', 'area', 'bar', 'combo', 'multi'])
