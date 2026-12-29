'use client'

export default function OfflineRetryButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="h-control whitespace-nowrap rounded-lg bg-accent-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-accent-600"
    >
      {label}
    </button>
  )
}
