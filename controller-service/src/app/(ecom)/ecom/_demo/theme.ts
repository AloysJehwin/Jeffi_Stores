export const ACCENT = 'var(--org-burgundy)'

export const STATUS_CLASSES: Record<string, string> = {
  pending: 'org-rose org-burgundy-text',
  processing: 'org-sand text-foreground',
  shipped: 'org-sand text-foreground',
  delivered: 'org-sage org-sage-text',
  cancelled: 'bg-[var(--org-rose-deep)] text-[var(--org-burgundy-deep)]',
  paid: 'org-sage org-sage-text',
  refunded: 'bg-[var(--org-rose-deep)] text-[var(--org-burgundy-deep)]',
}
