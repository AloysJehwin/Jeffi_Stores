// label: Services in two ruled columns
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="border-t border-border-default bg-surface py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <header className="grid gap-6 md:grid-cols-12 md:items-end">
              <div className="md:col-span-7">
                <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                  {w.label.services}
                </p>
                <h2 className="mt-5 font-display text-3xl tracking-tight text-foreground sm:text-4xl lg:text-5xl text-balance">{w.services_title}</h2>
              </div>
              <p className="text-base leading-relaxed text-foreground-secondary md:col-span-5 text-pretty">{w.services_lead}</p>
            </header>
            <Services className="mt-12 grid grid-cols-1 border-t border-border-default md:mt-16 md:grid-cols-2 md:gap-x-16">
              {s => (
                <article className="flex flex-col gap-3 border-b border-border-default py-8 md:last:odd:col-span-2">
                  <div className="flex items-baseline justify-between gap-6">
                    <h3 className="min-w-0 break-words font-display text-xl tracking-tight text-foreground text-balance">
                      <span className="me-3 text-sm font-medium tabular-nums text-accent-700">{s.number}</span>
                      {s.title}
                    </h3>
                    {s.price && <p className="shrink-0 text-sm font-medium uppercase tracking-wider text-foreground">{s.price}</p>}
                  </div>
                  {s.description && <p className="max-w-xl text-base leading-relaxed text-foreground-secondary text-pretty">{s.description}</p>}
                </article>
              )}
            </Services>
          </div>
        </section>
      )}
    </Words>
  )
}
