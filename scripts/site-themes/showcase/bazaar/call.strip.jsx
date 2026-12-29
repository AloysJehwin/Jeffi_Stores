// label: A slim bright strip: the heading at the start and one dark button at the end, stacked on a phone
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-accent-400 px-4 py-8 text-secondary-900 sm:px-6 md:py-10">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 md:flex-row md:items-center md:justify-between md:gap-10">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl text-balance">{w.call_title}</h2>
              {w.call_lead && <p className="mt-2 max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.call_lead}</p>}
            </div>
            <Link
              href={w.reach.href}
              target={w.reach.target}
              className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-md bg-secondary-900 px-6 text-base font-bold text-white transition-colors hover:bg-secondary-800 sm:w-auto"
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
