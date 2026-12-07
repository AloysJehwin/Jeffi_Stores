/** A button or chip label that ends in an ellipsis rather than spilling, with the whole of it on hover. */
export default function Truncate({ children }: { children: string }) {
  return (
    <span className="min-w-0 truncate" title={children}>
      {children}
    </span>
  )
}
