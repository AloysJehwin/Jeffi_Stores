/** The e-invoice portal holds this invoice under its IRN, so it never changes again; a cancelled registration no longer holds it. */
export const isRegistered = (o: { irn?: string | null; irn_status?: string | null }): boolean => !!o.irn && o.irn_status !== 'cancelled'
