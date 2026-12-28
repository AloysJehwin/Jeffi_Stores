// label: Numbers in a ruled row
// needs: numbers2
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="numbers-title" className="border-y border-border-default bg-surface-secondary">
          <div className="mx-auto max-w-6xl px-5 py-12 sm:px-8 md:py-16">
            <h2 id="numbers-title" className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
              <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-700" />
              {w.numbers_title}
            </h2>
            <Stats limit={4} className="mt-8 flex flex-wrap gap-x-12 gap-y-8 md:gap-x-20">
              {s => (
                <div className="min-w-[8rem]">
                  <p className="font-display text-4xl tracking-tight text-foreground sm:text-5xl">{s.value}</p>
                  <p className="mt-2 text-xs font-medium uppercase tracking-[0.18em] text-foreground-secondary text-pretty">{s.label}</p>
                </div>
              )}
            </Stats>
          </div>
        </section>
      )}
    </Words>
  )
}
