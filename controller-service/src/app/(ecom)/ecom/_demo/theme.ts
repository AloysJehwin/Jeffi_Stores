export const ACCENT = 'var(--org-accent)'

export const STATUS_CLASSES: Record<string, string> = {
  pending: 'org-blush org-accent-text',
  processing: 'org-mist text-foreground',
  shipped: 'org-mist text-foreground',
  delivered: 'org-mint org-mint-text',
  cancelled: 'bg-[var(--org-blush-deep)] text-[var(--org-accent-deep)]',
  paid: 'org-mint org-mint-text',
  refunded: 'bg-[var(--org-blush-deep)] text-[var(--org-accent-deep)]',
}
