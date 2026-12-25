// Custom dashboards: the widget, layout and query shapes shared by the browser and the server.
// Plain types and small helpers only; the catalog's SQL lives in ./catalog (server).

/** 'money' is the store's own; 'charge' is what Jeffi charges it, in rupees in every country. */
export type Format = 'money' | 'charge' | 'count' | 'pct' | 'number' | 'days' | 'hours' | 'rating'

export type WidgetType = 'tile' | 'number' | 'line' | 'bar' | 'area' | 'hbar' | 'pie' | 'donut' | 'funnel' | 'table' | 'progress'

export const WIDGET_TYPES: WidgetType[] = ['tile', 'number', 'line', 'area', 'bar', 'hbar', 'pie', 'donut', 'funnel', 'table', 'progress']

/** Over time: one bucket per grain step. 'weekday' and 'hour_of_day' fold the range onto a week or a day. */
export type Grain = 'auto' | 'hour' | 'day' | 'week' | 'month' | 'quarter' | 'year' | 'weekday' | 'hour_of_day'

export const GRAINS: Grain[] = ['auto', 'hour', 'day', 'week', 'month', 'quarter', 'year', 'weekday', 'hour_of_day']

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last_month' | '90d' | 'quarter' | 'fy' | '12m'

/** 'page': the page's or dashboard's own period. */
export type RangeSpec = { kind: 'page' } | { kind: 'preset'; preset: RangePreset } | { kind: 'custom'; from: string; to: string }

export type Compare = 'none' | 'previous' | 'year'

export type FilterOp = 'is' | 'is_not' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains'

export interface FilterSpec {
  dim: string
  op: FilterOp
  values: string[]
}

export interface SeriesSpec {
  measure: string
  label?: string
  color?: string
  filters?: FilterSpec[]
}

export interface WidgetConfig {
  /** Unique in its layout. */
  id: string
  /** A page default this widget shows (WidgetArea items); its own config fields below are then overrides. */
  builtin?: string
  type: WidgetType
  /** Quarter widths on a wide screen (1-4); phones reflow. */
  w: 1 | 2 | 3 | 4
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
}

export interface AreaLayout {
  v: 1
  widgets: WidgetConfig[]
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
}

export interface CatalogDimMeta {
  id: string
  kind: 'enum' | 'text' | 'bool' | 'number' | 'date'
  /** i18n key under admin.analytics.dims. */
  label: string
  values?: string[]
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
export const MAX_FILTERS = 8
export const MAX_LIMIT = 50
export const DEFAULT_LIMIT = 10
/** The widest bucket count a time chart asks for; a finer grain over a long range falls back to a coarser one. */
export const MAX_BUCKETS = 400

export const isTimeChart = (t: WidgetType) => t === 'line' || t === 'area' || t === 'bar'
export const isDimChart = (t: WidgetType) => t === 'hbar' || t === 'pie' || t === 'donut'
