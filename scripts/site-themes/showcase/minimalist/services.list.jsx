// label: A numbered list of services beside a held heading
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="services" className="bg-surface py-16 md:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start lg:gap-16">
              <aside className="lg:sticky lg:top-24 lg:col-span-4">
                <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-700" />
                  {w.label.services}
                </p>
                <h2 className="mt-5 font-display text-3xl tracking-tight text-foreground md:text-4xl text-balance">{w.services_title}</h2>
                <p className="mt-5 max-w-sm text-base leading-relaxed text-foreground-secondary text-pretty">{w.services_lead}</p>
                <Link href={w.reach.href} target={w.reach.target} className="mt-8 inline-flex min-h-11 items-center gap-2 bg-primary-700 px-5 text-sm font-medium text-white transition-colors hover:bg-primary-800 whitespace-nowrap">
                  <Icon name={w.reach.icon} size="sm" />
                  {w.cta}
                </Link>
              </aside>
              <div className="lg:col-span-8">
                <Services className="flex flex-col border-t border-border-default">
                  {s => (
                    <article className="flex gap-4 border-b border-border-default py-7 sm:gap-6 md:py-9">
                      <span className="w-8 shrink-0 pt-1 text-sm font-medium tabular-nums text-accent-700 sm:w-10">{s.number}</span>
                      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
                        <div className="min-w-0">
                          <h3 className="break-words font-display text-lg tracking-tight text-foreground md:text-xl text-balance">{s.title}</h3>
                          {s.description && <p className="mt-2 max-w-xl text-base leading-relaxed text-foreground-secondary text-pretty">{s.description}</p>}
                        </div>
                        {s.price && <p className="shrink-0 text-sm font-medium uppercase tracking-wider text-foreground sm:pt-1 sm:text-end">{s.price}</p>}
                      </div>
                    </article>
                  )}
                </Services>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
