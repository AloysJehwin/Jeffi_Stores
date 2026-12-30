// label: A single line asking to get in touch
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section aria-labelledby="call-title" className="border-y border-border-default bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-12 sm:px-8 md:flex-row md:items-center md:justify-between md:py-16">
            <div className="max-w-2xl">
              <h2 id="call-title" className="font-display text-2xl tracking-tight text-foreground sm:text-3xl text-balance">{w.call_title}</h2>
              <p className="mt-3 text-base leading-relaxed text-foreground-secondary text-pretty">{w.call_lead}</p>
            </div>
            <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-12 shrink-0 items-center gap-3 self-start border-b border-foreground py-2 text-sm font-medium uppercase tracking-[0.15em] text-foreground transition-colors hover:border-accent-700 hover:text-accent-700 md:self-auto whitespace-nowrap">
              <Icon name={w.reach.icon} size="sm" />
              {w.cta}
              <Icon name="arrow-right" size="sm" />
            </Link>
          </div>
        </section>
      )}
    </Words>
  )
}
