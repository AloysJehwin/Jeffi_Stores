// Flow and chapter definitions for the ecom demo. Kept separate from store.ts so the engine
// stays lean. Chapters are grouped into flows; auto-play cycles within the active flow.
// Their words are controller.ecom.demo.flows.<id> and demo.chapters.<id>.

export type FlowId = 'shop' | 'fulfil' | 'stock' | 'finance' | 'b2b' | 'grow'

export interface Flow {
  id: FlowId
}

export const FLOWS: Flow[] = [
  { id: 'shop' },
  { id: 'fulfil' },
  { id: 'stock' },
  { id: 'finance' },
  { id: 'b2b' },
  { id: 'grow' },
]

export interface Chapter {
  id: string
  flow: FlowId
  surface: 'storefront' | 'admin'
  focus: string
}

export const CHAPTERS: Chapter[] = [
  // shop
  { id: 'browse', flow: 'shop', surface: 'storefront', focus: 'catalogue' },
  { id: 'product', flow: 'shop', surface: 'storefront', focus: 'product' },
  { id: 'cart', flow: 'shop', surface: 'storefront', focus: 'cart' },
  { id: 'pay', flow: 'shop', surface: 'storefront', focus: 'checkout' },
  // fulfil
  { id: 'dashboard', flow: 'fulfil', surface: 'admin', focus: 'dashboard' },
  { id: 'processing', flow: 'fulfil', surface: 'admin', focus: 'order' },
  { id: 'ship', flow: 'fulfil', surface: 'admin', focus: 'shipment' },
  { id: 'docs', flow: 'fulfil', surface: 'admin', focus: 'docs' },
  // stock
  { id: 'inventory', flow: 'stock', surface: 'admin', focus: 'inventory' },
  { id: 'po', flow: 'stock', surface: 'admin', focus: 'po' },
  { id: 'grn', flow: 'stock', surface: 'admin', focus: 'grn' },
  // finance
  { id: 'settlement', flow: 'finance', surface: 'admin', focus: 'settlement' },
  { id: 'gstinvoice', flow: 'finance', surface: 'admin', focus: 'gstinvoice' },
  { id: 'reports', flow: 'finance', surface: 'admin', focus: 'reports' },
  // b2b
  { id: 'return', flow: 'b2b', surface: 'admin', focus: 'return' },
  { id: 'quote', flow: 'b2b', surface: 'admin', focus: 'quote' },
  { id: 'rfq', flow: 'b2b', surface: 'admin', focus: 'rfq' },
  // grow
  { id: 'campaign', flow: 'grow', surface: 'admin', focus: 'campaign' },
  { id: 'coupon', flow: 'grow', surface: 'admin', focus: 'coupon' },
  { id: 'crm', flow: 'grow', surface: 'admin', focus: 'crm' },
]

// Global indices grouped by flow, so auto-play and the chapter rail cycle within one flow.
export const FLOW_CHAPTERS: Record<FlowId, number[]> = FLOWS.reduce(
  (acc, f) => {
    acc[f.id] = CHAPTERS.map((c, i) => (c.flow === f.id ? i : -1)).filter(i => i >= 0)
    return acc
  },
  {} as Record<FlowId, number[]>
)
