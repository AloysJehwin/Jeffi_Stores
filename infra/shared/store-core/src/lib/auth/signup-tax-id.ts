import { isGstin } from '@jeffi/gst'

export const GSTIN_INVALID = "This isn't a valid GSTIN. It has 15 characters, like 29ABCDE1234F1Z5."

/** The tax number of a business sign-up as it is kept: a GSTIN in India, any tax ID or '' abroad. Null: refused. */
export function signupTaxId(input: unknown, isIndia: boolean): string | null {
  const id = String(input ?? '')
    .trim()
    .toUpperCase()
  return isIndia && !isGstin(id) ? null : id
}
