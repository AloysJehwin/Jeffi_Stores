'use client'

export default function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`ecom-focus relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] ${on ? 'ecom-accent-bg' : 'bg-[var(--org-mist-deep)]'}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[18px] rtl:-translate-x-[18px]' : 'translate-x-0.5 rtl:-translate-x-0.5'}`} />
    </button>
  )
}
