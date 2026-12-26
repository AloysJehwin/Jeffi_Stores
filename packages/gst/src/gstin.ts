/** State code, PAN, entity number, Z (D or C for who deducts or collects tax), check character. */
const GSTIN = /^(?:0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z][0-9A-Z]{2}$/

/** Whether a text is written like a GSTIN. The check character isn't reckoned. */
export const isGstin = (v?: string | null): boolean => GSTIN.test((v ?? '').trim().toUpperCase())

/** What a GSTIN field keeps of what is typed or pasted: letters and digits, in capitals. */
export const gstinInput = (v: string): string =>
  v
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 15)
