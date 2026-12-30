import type { ParseError } from './types'

// Limits and cell hygiene. Every cell of an uploaded statement is untrusted text.

// A parse that cannot go on; index.ts turns it into the ParseResult error.
export class StatementError extends Error {
  constructor(readonly code: ParseError, readonly detail?: string, readonly candidates?: string[]) {
    super(detail ? `${code}: ${detail}` : code)
  }
}

export const MAX_BYTES = 15 * 1024 * 1024
export const MAX_ROWS = 50_000
export const MAX_COLS = 60
export const MAX_CELL = 1000
export const MAX_PDF_PAGES = 1500

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g

export function cleanText(v: unknown, max = MAX_CELL): string {
  if (v == null) return ''
  let s = typeof v === 'string' ? v : String(v)
  if (s.length > max * 4) s = s.slice(0, max * 4)
  s = s.replace(CONTROL, '').replace(/[\s\u00A0]+/g, ' ').trim()
  // Spreadsheet text forcing: ="0012345" (KVB) and _0012345 (SBI) keep a number's leading zeros.
  if (/^="[^"]*"$/.test(s)) s = s.slice(2, -1).trim()
  else if (/^_\d/.test(s)) s = s.slice(1)
  return s.length > max ? s.slice(0, max).trim() : s
}

const NUMBERISH = /^[(+-]?\s*(?:₹|rs\.?|inr)?\s*[\d,]*\.?\d+\s*\)?\s*(?:cr|dr)?\.?$/i

// A kept text that a spreadsheet would run as a formula loses its = + - @ prefix; numbers stay as they are.
export function defuse(s: string): string {
  if (!s || !/^[=+\-@\t\r]/.test(s) || NUMBERISH.test(s)) return s
  return s.replace(/^[=+\-@\t\r\s]+/, '')
}

export const keep = (v: unknown, max = MAX_CELL): string => defuse(cleanText(v, max))

// Header labels compared loosely: case, dots, currency notes and spacing ignored.
export function normLabel(v: string): string {
  return cleanText(v, 120)
    .toLowerCase()
    .replace(/\(s\)/g, 's') // "DEPOSIT(S)"
    .replace(/\((?:\s*(?:inr|rs\.?|in rs\.?|₹|amount in rs\.?)\s*)\)/g, ' ')
    .replace(/\b(?:in rs|inr|rs)\b\.?/g, ' ')
    .replace(/₹/g, ' ')
    .replace(/[.:#_*]/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim()
}

export const isBlankRow = (row: string[]): boolean => row.every(c => !c)

export const joinRow = (row: string[]): string => row.filter(Boolean).join(' ')
