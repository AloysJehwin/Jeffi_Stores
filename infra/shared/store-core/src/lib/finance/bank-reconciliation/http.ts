import 'server-only'
import { NextResponse } from 'next/server'

// Small helpers for the Finance → Bank routes. Errors are codes; the tab translates them.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)

const STATUS: Record<string, number> = {
  not_found: 404,
  account_not_found: 404,
  record_not_found: 404,
  already_imported: 409,
  already_undone: 409,
  conflict: 409,
  has_links: 409,
  line_closed: 409,
  record_overlinked: 409,
  too_large: 413,
}

export const fail = (error: string, status?: number) => NextResponse.json({ error }, { status: status ?? STATUS[error] ?? 400 })

export async function jsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await request.json()
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export const text = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Rupees from a form ("1250.50" or 1250.5) → paise; undefined when absent, NaN when not a number. */
export function rupeesToPaise(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}
