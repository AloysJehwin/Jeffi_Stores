// label: A pastel rounded panel within the page width with one soft round shape in its corner, the heading centred over the lead and one rounded button
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface px-5 py-12 sm:px-8 md:py-16">
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[2rem] bg-primary-100 px-6 py-12 text-center text-secondary-900 sm:px-12 md:py-16">
            <span aria-hidden="true" className="absolute -end-16 -top-16 h-48 w-48 rounded-full bg-primary-50" />
            <div className="relative mx-auto max-w-2xl">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.call_title}</h2>
              {w.call_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.call_lead}</p>}
              <Link
                href={w.reach.href}
                target={w.reach.target}
                className="mt-8 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary-700 px-7 text-base font-semibold text-white shadow-md shadow-primary-900/10 transition-colors hover:bg-primary-800 sm:w-auto"
              >
                <Icon name={w.reach.icon} size="sm" />
                {w.cta}
              </Link>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
