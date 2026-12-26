// A shopper's payment reference for a manual method in a store abroad: 4 to 64 letters, digits, spaces and # / . _ -,
// trimmed, inner spaces made one. An Indian store takes what it always took. Client-safe; the app keeps a copy that a
// test holds equal (mobile-service/test/client/manual-reference.test.ts).
export const REFERENCE_MAX = 64

const REFERENCE_RE = /^[A-Za-z0-9 #/._-]{4,64}$/

export const normalizeReference = (v: string) => v.trim().replace(/\s+/g, ' ')

/** Whether a store abroad takes the reference, read as normalizeReference leaves it. */
export const referenceOk = (v: string) => REFERENCE_RE.test(normalizeReference(v))
