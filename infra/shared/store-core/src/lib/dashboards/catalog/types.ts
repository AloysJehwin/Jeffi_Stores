import type { Format } from '../types'

// The metric catalog's shape. Every SQL fragment here is written by us; a query only ever picks
// cubes, measures and dimensions by id, and every value it carries goes in as a bind parameter.

export interface TimeCol {
  sql: string
  /** 'date' columns compare as the store's days already; timestamps convert to the store's clock first. */
  type: 'ts' | 'date'
}

export interface Dim {
  /** Grouping and filter expression. */
  sql: string
  /** The expression for a store outside India, where it differs. */
  abroad?: string
  kind: 'enum' | 'text' | 'bool' | 'number' | 'date'
  /** i18n key under admin.analytics.dims (shared by cubes that mean the same thing). */
  label: string
  /** Known values of an enum (labels under admin.analytics.values.<label>.<value> when present). */
  values?: string[]
  /** Shown name for a grouped key, e.g. the product's name while grouping by its id. */
  name?: string
  /** Joins (cube.joins keys) the expression needs. */
  joins?: string[]
  /** A scope the dimension itself needs beyond the cube's (names of customers, say). */
  scope?: string
}

export interface Cube {
  id: string
  /** The admin scope every measure of the cube needs, unless the measure names its own. */
  scope: string
  /** FROM clause with the alias the fragments use. */
  from: string
  /** Rows that never count (drafts, test rows, bots). */
  where?: string
  time: Record<string, TimeCol>
  joins?: Record<string, string>
  dims: Record<string, Dim>
  /** SQL giving the currency the cube's money is in when it is the source's own (an ads account's), not the store's. */
  currency?: string
}

export interface Measure {
  id: string
  cube: string
  /** Picker group (orders, revenue, customers, ...). */
  group: string
  /** Aggregate SQL over the cube's alias. */
  expr: string
  format: Format
  /** Time column the range applies to; null: a snapshot of now, the range does not apply. */
  time: string | null
  better?: 'up' | 'down'
  scope?: string
  /** Joins (cube.joins keys) the expression needs. */
  joins?: string[]
}

export interface Catalog {
  cubes: Record<string, Cube>
  measures: Record<string, Measure>
}

/** The store's clock in SQL, read once a query ('Asia/Kolkata' for an Indian store). */
export const STORE_TZ = '(SELECT public.store_tz())'
