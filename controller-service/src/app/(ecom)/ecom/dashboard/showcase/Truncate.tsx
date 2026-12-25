import Ltr from '@/components/ui/Ltr'

/** A button or chip label that ends in an ellipsis rather than spilling, with the whole of it on hover. `ltr` for a phone
 *  number or an address. */
export default function Truncate({ children, ltr }: { children: string; ltr?: boolean }) {
  return (
    <span className="min-w-0 truncate" title={children}>
      {ltr ? <Ltr>{children}</Ltr> : children}
    </span>
  )
}
