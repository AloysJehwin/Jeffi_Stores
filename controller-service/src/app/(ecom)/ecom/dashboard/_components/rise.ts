/** A CSS entrance for above-the-fold content: it runs at first paint (no script) and leaves no transform behind. */
export const RISE = 'animate-fade-in-up motion-reduce:animate-none'
export const rise = (delayMs = 0) => ({ animationDuration: '600ms', animationDelay: `${delayMs}ms`, animationFillMode: 'backwards' as const })
