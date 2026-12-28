// label: Headline over a wide photo
// needs: photo
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface">
          <div className="mx-auto max-w-6xl px-5 pt-14 sm:px-8 md:pt-24">
            <Reveal effect="fade-up">
              <div className="grid gap-8 md:grid-cols-12 md:items-end">
                <div className="md:col-span-8">
                  <p className="flex items-center gap-3 text-xs font-medium uppercase tracking-[0.2em] text-foreground-muted text-pretty">
                    <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-accent-700" />
                    {w.eyebrow}
                  </p>
                  <h1 className="mt-6 break-words font-display text-4xl font-semibold leading-[1.06] tracking-tight text-foreground sm:text-5xl lg:text-7xl text-balance">{w.headline}</h1>
                </div>
                <div className="md:col-span-4">
                  <p className="text-base leading-relaxed text-foreground-secondary text-pretty">{w.lead}</p>
                  <Link href={w.reach.href} target={w.reach.target} className="mt-6 inline-flex min-h-12 items-center gap-2 bg-primary-700 px-6 text-base font-medium text-white transition-colors hover:bg-primary-800 whitespace-nowrap">
                    <Icon name={w.reach.icon} size="sm" />
                    {w.cta}
                  </Link>
                </div>
              </div>
            </Reveal>
          </div>
          <div className="mx-auto mt-12 max-w-7xl md:mt-16 md:px-8">
            <Reveal effect="fade" delay={0.15}>
              <BusinessPicture index={0} aspect="21:9" priority sizes="(min-width: 1280px) 1216px, 100vw" className="md:rounded-md" />
            </Reveal>
          </div>
        </section>
      )}
    </Words>
  )
}
