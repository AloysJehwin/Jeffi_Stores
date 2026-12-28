// label: A line between heavy double rules asking to get in touch, with the main button under it
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-surface py-12 text-secondary-900 md:py-16">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="border-y-4 border-secondary-900 py-[3px]">
              <div className="flex flex-col items-center border-y border-secondary-900 px-2 py-10 text-center md:py-14">
                <h2 className="max-w-4xl break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.call_title}</h2>
                {w.call_lead && <p className="mt-5 max-w-prose text-base leading-relaxed text-secondary-900/90 md:text-lg text-pretty">{w.call_lead}</p>}
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  className="mt-8 inline-flex min-h-14 w-full items-center justify-center gap-3 bg-primary-700 px-8 text-lg font-semibold text-white transition-colors hover:bg-primary-800 sm:w-auto whitespace-nowrap"
                >
                  <Icon name={w.reach.icon} size="sm" />
                  {w.cta}
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
