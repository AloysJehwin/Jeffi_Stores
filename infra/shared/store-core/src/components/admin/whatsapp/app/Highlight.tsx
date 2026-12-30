'use client'

/** `text` with the first case-insensitive match of `q` marked (search results). */
export default function Highlight({ text, q, className = 'rounded bg-primary-500/20 px-0.5 text-foreground' }: { text: string; q: string; className?: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className={className}>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}
