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
