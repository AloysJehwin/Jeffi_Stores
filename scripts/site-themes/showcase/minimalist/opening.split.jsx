// label: Headline with a photo at the side
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface">
          <div className="mx-auto max-w-6xl px-5 pb-16 pt-14 sm:px-8 md:pb-24 md:pt-24">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center lg:gap-16">
              <div className="lg:col-span-7">
                <Reveal effect="fade-up">
                  <p className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                    <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-700" />
                    {w.eyebrow}
                  </p>
                  <h1 className="mt-6 break-words font-display text-4xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl lg:text-6xl text-balance">{w.headline}</h1>
                  <p className="mt-6 max-w-xl text-base leading-relaxed text-foreground-secondary sm:text-lg text-pretty">{w.lead}</p>
                </Reveal>
                <Reveal effect="fade-up" delay={0.15}>
                  <div className="mt-10 flex flex-wrap gap-3">
                    <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 items-center gap-2 bg-primary-700 px-6 text-base font-medium text-white transition-colors hover:bg-primary-800 whitespace-nowrap">
                      <Icon name={w.reach.icon} size="sm" />
                      {w.cta}
                    </Link>
                    <Link href="#services" className="inline-flex min-h-12 items-center gap-2 border border-border-default px-6 text-base font-medium text-foreground transition-colors hover:border-primary-700 whitespace-nowrap">
                      {w.cta2}
                      <Icon name="arrow-right" size="sm" />
                    </Link>
                  </div>
                </Reveal>
              </div>
              <div className="lg:col-span-5">
                <Reveal effect="fade" delay={0.2}>
                  <BusinessPicture index={0} aspect="4:5" priority sizes="(min-width: 1024px) 40vw, 100vw" className="rounded-md" />
                </Reveal>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
