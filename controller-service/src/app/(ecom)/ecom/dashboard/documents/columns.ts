export const DOCUMENT_COLUMNS = ['when', 'type', 'number', 'design', 'total', 'charged', ''] as const
export const DOCUMENT_TYPES = ['invoice', 'quotation', 'receipt', 'packing_slip', 'label', 'purchase_order'] as const
export const isDocumentType = (v: string): v is (typeof DOCUMENT_TYPES)[number] => (DOCUMENT_TYPES as readonly string[]).includes(v)
