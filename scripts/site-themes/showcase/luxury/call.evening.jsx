// label: A dark band with the heading centred in light capitals over a short rule and one outlined button
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-secondary-900 py-20 text-white sm:py-24 lg:py-32">
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-8">
            <h2 className="break-words font-display text-3xl font-light uppercase leading-snug tracking-[0.12em] sm:text-4xl lg:text-5xl text-balance">{w.call_title}</h2>
            <span aria-hidden="true" className="mx-auto mt-8 block h-px w-12 bg-primary-300" />
            {w.call_lead && <p className="mx-auto mt-8 max-w-prose text-base leading-relaxed text-white/90 sm:text-lg text-pretty">{w.call_lead}</p>}
            <Link
              href={w.reach.href}
              target={w.reach.target}
              className="mt-10 inline-flex min-h-12 max-w-full items-center justify-center gap-3 border border-primary-300 px-8 py-3 text-center text-xs font-medium uppercase tracking-[0.24em] text-primary-300 transition-colors hover:bg-primary-300 hover:text-secondary-900"
            >
              <Icon name={w.reach.icon} size="sm" />
              {w.cta}
            </Link>
          </div>
        </section>
      )}
    </Words>
  )
}
