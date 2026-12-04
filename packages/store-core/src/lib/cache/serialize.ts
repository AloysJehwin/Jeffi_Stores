// JSON that keeps the Date objects pg returns, so a cached row reads like a fresh one.

const DATE = '__jc_date'

export function encode(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value, function (this: any, key: string, v: unknown) {
    const raw = this[key]
    if (raw instanceof Date) return { [DATE]: Number.isNaN(raw.getTime()) ? null : raw.toISOString() }
    return v
  })
}

export function decode<T>(payload: string): T {
  return JSON.parse(payload, (_key, v) => {
    if (v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, DATE)) {
      return new Date(v[DATE] ?? NaN)
    }
    return v
  }) as T
}
