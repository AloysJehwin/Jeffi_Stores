// label: The call heading running across a dark strip in giant capitals, then a bright band with the lead and one loud main button; with reduced motion the strip gives way to the heading set still
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="call-title" className="bg-primary-700 text-white">
          <div aria-hidden="true" className="border-b-8 border-accent-400 bg-secondary-900 py-5 text-accent-400 motion-reduce:hidden sm:py-6">
            <Marquee speed="slow">
              <span className="flex items-center gap-10 font-display text-5xl/[1] font-normal uppercase tracking-tight sm:text-6xl/[1] lg:text-7xl/[1]">
                {w.call_title}
                <Icon name="sparkle" size="lg" />
                {w.call_title}
                <Icon name="sparkle" size="lg" />
                {w.call_title}
                <Icon name="sparkle" size="lg" />
              </span>
            </Marquee>
          </div>
          <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 py-12 sm:px-8 md:py-16 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <div className="min-w-0">
              <h2 id="call-title" className="sr-only break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight motion-reduce:not-sr-only sm:text-6xl/[0.9] text-balance">{w.call_title}</h2>
              <p className="max-w-prose text-xl leading-relaxed text-white/90 motion-reduce:mt-6 sm:text-2xl text-pretty">{w.call_lead}</p>
            </div>
            <Link
              href={w.reach.href}
              target={w.reach.target}
              className="inline-flex min-h-14 shrink-0 items-center justify-center gap-3 self-stretch bg-accent-400 px-8 py-3 text-center font-display text-2xl/[1] font-normal uppercase text-secondary-900 transition-colors hover:bg-white sm:self-start lg:self-auto"
            >
              <Icon name={w.reach.icon} size="md" />
              {w.cta}
            </Link>
          </div>
        </section>
      )}
    </Words>
  )
}
