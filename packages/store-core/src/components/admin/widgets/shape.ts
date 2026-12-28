import type { Derive, Format, ResultSeries, WidgetConfig, WidgetResult } from '@/lib/dashboards/types'

// What a card does to its answer before drawing it: a value worked out from two, the rest past the top ones as one more
// part, and each step as a running total, a recent average or a share. Plain functions, so the download gets the same.

/** The key of the "everything else" part. */
export const OTHERS = '__others'

type N = number | null

const op = (d: Derive, a: N, b: N): N => {
  if (a == null || b == null) return null
  if (d === 'add') return a + b
  if (d === 'sub') return a - b
  return b === 0 ? null : a / b
}

/** The unit of a value worked out from two. */
export function derivedFormat(d: Derive, a: Format, b: Format): Format {
  if (d === 'pct') return 'pct'
  if (d === 'add' || d === 'sub') return a
  return a !== b && b === 'count' ? a : 'number'
}

function derived(r: WidgetResult, d: Derive, name?: ShapeWords['derived']): WidgetResult {
  const [a, b, ...rest] = r.series
  if (!a || !b) return r
  const pair = (x: N[] | undefined, y: N[] | undefined) => x && y && x.map((v, i) => op(d, v, y[i] ?? null))
  const s: ResultSeries = {
    key: 'derived',
    measure: a.measure,
    label: name?.(d, a, b) ?? '',
    format: derivedFormat(d, a.format, b.format),
    better: a.better,
    total: op(d, a.total, b.total),
    compareTotal: op(d, a.compareTotal, b.compareTotal),
    values: pair(a.values, b.values) ?? [],
    ...(a.compareValues && b.compareValues && { compareValues: pair(a.compareValues, b.compareValues)! }),
  }
  return { ...r, series: [s, ...rest] }
}

/** Steps a recent average spans, by grain. */
const WINDOW: Record<string, number> = { hour: 6, day: 7, week: 4, month: 3 }

const running = (v: N[]): N[] => {
  let sum = 0
  return v.map((x) => (x == null ? (sum ? sum : null) : (sum += x)))
}

const recent = (v: N[], w: number): N[] =>
  v.map((_, i) => {
    const part = v.slice(Math.max(0, i - w + 1), i + 1).filter((x): x is number => x != null)
    return part.length ? part.reduce((a, b) => a + b, 0) / part.length : null
  })

function calc(r: WidgetResult, kind: NonNullable<WidgetConfig['calc']>): WidgetResult {
  if (r.kind === 'total') return r
  if (kind === 'share') {
    // Over time with several values: each one's part of the step; one value, or by group: its part of the whole.
    const across = r.kind === 'time' && r.series.length > 1
    const sums = across ? r.labels.map((_, i) => r.series.reduce((t, s) => t + (s.values[i] ?? 0), 0)) : []
    return {
      ...r,
      series: r.series.map((s) => {
        const whole = s.values.reduce<number>((t, v) => t + (v ?? 0), 0)
        const of = (v: N, i: number) => {
          const base = across ? sums[i] : r.kind === 'dim' && s.total ? s.total : whole
          return v == null || !base ? null : v / base
        }
        return { ...s, format: 'pct', total: s.total == null ? null : 1, compareTotal: null, values: s.values.map(of), compareValues: undefined }
      }),
    }
  }
  if (r.kind !== 'time') return r
  const w = WINDOW[r.grain ?? ''] ?? 3
  const f = kind === 'cum' ? running : (v: N[]) => recent(v, w)
  return { ...r, series: r.series.map((s) => ({ ...s, values: f(s.values), ...(s.compareValues && { compareValues: f(s.compareValues) }) })) }
}

/** One more part for the rest past the top ones, when the parts add up to the whole. */
function others(r: WidgetResult, adds: (measure: string) => boolean, label?: string): WidgetResult {
  const s = r.series[0]
  if (r.kind !== 'dim' || !s || s.total == null || !adds(s.measure)) return r
  const shown = s.values.reduce<number>((t, v) => t + (v ?? 0), 0)
  const rest = s.total - shown
  if (!(rest > 0.000001)) return r
  const restOf = (x: ResultSeries) => {
    const sum = x.values.reduce<number>((t, v) => t + (v ?? 0), 0)
    return x.total == null ? null : Math.max(0, x.total - sum)
  }
  return {
    ...r,
    labels: [...r.labels, OTHERS],
    ...(label && { names: { ...r.names, [OTHERS]: label } }),
    series: r.series.map((x) => ({
      ...x,
      values: [...x.values, adds(x.measure) ? restOf(x) : null],
      ...(x.compareValues && { compareValues: [...x.compareValues, null] }),
    })),
  }
}

export interface ShapeWords {
  /** Whether a measure's parts add up to its whole (the catalog's `adds`). */
  adds?: (measure: string) => boolean
  /** The name of a value worked out from two. */
  derived?: (d: Derive, a: ResultSeries, b: ResultSeries) => string
  /** The name of the rest past the top ones. */
  others?: string
}

/** The answer as the card draws it. */
export function shape(cfg: WidgetConfig, r: WidgetResult, words: ShapeWords = {}): WidgetResult {
  let out = r
  if (cfg.derive && out.series.length > 1) out = derived(out, cfg.derive, words.derived)
  if (cfg.others) out = others(out, words.adds ?? (() => false), words.others)
  if (cfg.calc) out = calc(out, cfg.calc)
  return out
}
