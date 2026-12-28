// label: Like an engraved invitation: a centred panel framed by a thin double rule holds the headline, the lead and the two actions on a dark band
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-secondary-900 px-4 py-12 text-white sm:px-8 sm:py-20 lg:py-28">
              <Reveal effect="fade">
                <div className="mx-auto max-w-4xl border border-primary-300/60 p-1 sm:p-1.5">
                  <div className="border border-primary-300/40 px-5 py-14 text-center sm:px-12 sm:py-20 lg:px-20 lg:py-24">
                    <span aria-hidden="true" className="mx-auto block h-2 w-2 rotate-45 border border-primary-300" />
                    <h1 className="mx-auto mt-10 max-w-3xl break-words font-display text-3xl font-light uppercase leading-[1.15] tracking-[0.12em] sm:text-4xl lg:text-5xl text-balance">{w.headline}</h1>
                    <span aria-hidden="true" className="mx-auto mt-8 block h-px w-12 bg-primary-300" />
                    <p className="mx-auto mt-8 max-w-prose font-display text-lg font-light leading-relaxed text-white/90 sm:text-xl text-pretty">{w.lead}</p>
                    <div className="mt-10 flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-8">
                      <Link
                        href={w.reach.href}
                        target={w.reach.target}
                        className="inline-flex min-h-12 max-w-full items-center justify-center gap-3 border border-primary-300 px-7 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-primary-300 transition-colors hover:bg-primary-300 hover:text-secondary-900"
                      >
                        <Icon name={w.reach.icon} size="sm" />
                        {w.cta}
                      </Link>
                      <Link
                        href="#services"
                        className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 text-center text-xs font-medium uppercase tracking-[0.24em] text-white/90 underline decoration-primary-300/60 underline-offset-8 transition-colors hover:text-primary-300"
                      >
                        {w.cta2}
                        <Icon name="arrow-right" size="xs" className="rtl:-scale-x-100" />
                      </Link>
                    </div>
                    <div className="mt-12 flex items-center justify-center gap-4 sm:mt-16">
                      <span aria-hidden="true" className="h-px w-6 shrink-0 bg-primary-300/60 sm:w-10" />
                      <p className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium uppercase tracking-[0.24em] text-primary-300">
                        <span>{w.eyebrow}</span>
                        {b.location && <span aria-hidden="true">·</span>}
                        {b.location && <span>{b.location}</span>}
                      </p>
                      <span aria-hidden="true" className="h-px w-6 shrink-0 bg-primary-300/60 sm:w-10" />
                    </div>
                  </div>
                </div>
              </Reveal>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
