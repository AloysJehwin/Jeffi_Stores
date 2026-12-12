import { Info } from 'lucide-react'

/** n8n's notice: text in the form, no value. */
export default function NoticeField({ text }: { text: string }) {
  return (
    <div role="note" data-testid="notice-field" className="flex items-start gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground-secondary">
      <Info size={14} className="mt-0.5 shrink-0 text-accent-500" aria-hidden />
      <p className="min-w-0 whitespace-pre-line break-words">{text}</p>
    </div>
  )
}
