// label: A bright band with the logo or initial on a tilted round sticker and the main button
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <section className="bg-accent-400 px-5 py-16 sm:px-8 md:py-20">
              <div className="mx-auto flex max-w-5xl flex-col items-start gap-8 md:flex-row md:items-center md:gap-10">
                {b.logo ? (
                  <span className="flex h-24 w-24 shrink-0 rotate-6 items-center justify-center overflow-hidden rounded-full bg-white p-4 shadow-lg shadow-primary-900/15 md:h-32 md:w-32 md:p-5">
                    <Image src={b.logo} alt="" fit="contain" sizes="128px" className="h-full w-full" />
                  </span>
                ) : (
                  <span aria-hidden="true" className="flex h-24 w-24 shrink-0 rotate-6 items-center justify-center rounded-full bg-white font-display text-5xl font-bold text-primary-700 shadow-lg shadow-primary-900/15 md:h-32 md:w-32 md:text-6xl">
                    {b.initial}
                  </span>
                )}
                <div className="min-w-0 md:flex-1">
                  <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.call_title}</h2>
                  <p className="mt-3 max-w-prose text-lg text-secondary-900/90 text-pretty">{w.call_lead}</p>
                </div>
                <Link href={w.reach.href} target={w.reach.target} className="inline-flex min-h-14 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-primary-700 px-8 text-lg font-bold text-white shadow-xl shadow-primary-900/25 transition hover:-translate-y-0.5 hover:bg-primary-800 sm:w-auto">
                  <Icon name={w.reach.icon} size="md" />
                  <span>{w.cta}</span>
                </Link>
              </div>
            </section>
          )}
        </Business>
      )}
    </Words>
  )
}
