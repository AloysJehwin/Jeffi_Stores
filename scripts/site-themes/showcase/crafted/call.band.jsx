// label: A warm coloured band inside a stitched edge, the heading on one side and one light button on the other
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-700 px-5 py-14 text-white sm:px-8 md:py-20">
          <div className="mx-auto flex max-w-5xl flex-col items-start gap-8 rounded-3xl border-2 border-dashed border-white/40 p-6 sm:p-10 md:flex-row md:items-center md:justify-between md:gap-12 md:p-12">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.call_title}</h2>
              {w.call_lead && <p className="mt-4 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.call_lead}</p>}
            </div>
            <Link
              href={w.reach.href}
              target={w.reach.target}
              className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-7 text-base font-semibold text-primary-700 transition-colors hover:bg-primary-50 sm:w-auto"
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
