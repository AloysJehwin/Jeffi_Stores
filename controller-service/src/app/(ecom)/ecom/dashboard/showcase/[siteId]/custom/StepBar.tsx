import type { ReactNode } from 'react'

// The buttons that end a step, main one last. On a phone they stay at the foot of the screen while the card scrolls,
// above the phone's own edge, leaving its corner to the help button; one fills the width, two share it (button-row,
// globals.css). From md up a row at the card's end. The last thing in a card: it reaches to the card's edges.

export default function StepBar({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div data-step-bar=""
      className={`button-row mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-default pt-5 max-md:sticky max-md:bottom-0 max-md:z-20 max-md:-mx-4 max-md:-mb-4 max-md:rounded-b-2xl max-md:bg-surface-elevated max-md:px-4 max-md:pe-14 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] ${className}`}>
      {children}
    </div>
  )
}
