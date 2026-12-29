// Shapes the controller's customer dialogs share with their routes; no server code, so client components import them.

export type DeleteStep = 'close' | 'billing' | 'sites' | 'keys' | 'templates' | 'numbers' | 'data' | 'record'
export type DeleteBlocker = 'store' | 'flagship' | 'platform' | 'storeBuilding'

export interface DeletePreview {
  id: string
  slug: string
  name: string
  status: string
  services: string[]
  blocker: DeleteBlocker | null
  /** An earlier run closed it (terminated). */
  closed: boolean
  goes: {
    sites: { slug: string; host: string; domains: string[] }[]
    /** Plan and add-on lines still running or waiting for payment. */
    subscriptions: number
    keys: number
    templates: number
    numbers: string[]
    messages: number
    documents: number
  }
  stays: { invoices: number; invoicedInr: number; payments: number; paidInr: number; domains: number }
  /** Money left in the wallet: it stays there, named in the dialog and ticked on its own. */
  walletInr: number
  /** Nothing the law keeps (no invoices, payments, money or bought domains): the record goes too. */
  recordGoes: boolean
  /** Something is still to remove; false once a run has finished. */
  pending: boolean
}

export type DeleteResult =
  | { ok: true; steps: DeleteStep[]; removed: Record<string, number>; recordRemoved: boolean }
  | { ok: false; error: 'blocked' | 'walletNotAcknowledged' | 'notFound'; blocker?: DeleteBlocker }
  | { ok: false; error: 'stepFailed'; step: DeleteStep; message: string; steps: DeleteStep[] }

/** Why two customers may be one person. */
export type SameReason = 'mail' | 'phone' | 'tax'
/** A business of a customer: one workspace (tenant) with its own name, tax data, store and sites. */
export interface CustomerBusiness { id: string; slug: string; name: string; services: string[]; status: string }
/** A customer: the person who signs in (an owners row). */
export interface CustomerCard { id: string; email: string; name: string | null; phone: string | null; createdAt: string; businesses: CustomerBusiness[] }
export interface SameGroup { reasons: SameReason[]; customers: CustomerCard[] }

export type MergeBlocker = 'same' | 'notFound' | 'merged' | 'system' | 'bank'
export interface MergePreview {
  main: CustomerCard
  other: CustomerCard
  blocker: MergeBlocker | null
  moves: {
    /** The other's businesses, each keeping its name, tax data, wallet and invoices. */
    businesses: CustomerBusiness[]
    /** Businesses both already have: only the other's link goes. */
    shared: CustomerBusiness[]
    sites: { slug: string; name: string }[]
    walletInr: number
    invoices: number
    invoicedInr: number
    conversations: number
    leads: number
  }
  /** Small records the main one already has its own of (an onboarding draft, a referral code …): they stay with the other. */
  stays: number
  /** The main one has no phone: the other's moves to it. */
  phoneMoves: boolean
}
export type MergeResult = { ok: true; mergeId: string } | { ok: false; error: MergeBlocker | 'nameInvalid' }
export interface MergeRecord {
  id: string
  main: { id: string; email: string | null; name: string | null }
  merged: { id: string; email: string | null; name: string | null }
  businesses: number
  mergedBy: string | null
  createdAt: string
  undoneAt: string | null
}
export type UndoResult = { ok: true } | { ok: false; error: 'notFound' | 'undone' | 'laterMerge' }
