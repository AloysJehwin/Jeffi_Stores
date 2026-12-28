// label: A solid dark bar: the name in tall capitals at the start, the main action as a loud square button at the end, the sections as a row of capitals that scrolls sideways on a phone
// needs:
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <Business>
          {b => (
            <header id="top" className="bg-secondary-900 text-white">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 px-5 sm:gap-x-6 sm:px-8">
                <Link href="#top" className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2 xl:max-w-md xl:flex-initial">
                  {b.logo && <Image src={b.logo} alt="" aspect="1:1" fit="contain" sizes="44px" priority className="h-11 w-11 shrink-0 bg-white" />}
                  <span className="line-clamp-2 min-w-0 break-words font-display text-3xl/[0.9] font-normal uppercase tracking-tight lg:text-4xl/[0.9]">{b.name}</span>
                </Link>
                <Link
                  href={w.reach.href}
                  target={w.reach.target}
                  aria-label={w.reach.label}
                  className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 bg-accent-400 px-3 font-display text-xl/[1] font-normal uppercase text-secondary-900 transition-colors hover:bg-white sm:px-5 xl:order-last"
                >
                  <Icon name={w.reach.icon} size="sm" />
                  <span className="hidden sm:inline">{w.reach.label}</span>
                </Link>
                <nav aria-label={w.label.sections} className="-mx-5 grow basis-full border-t-4 border-primary-700 sm:-mx-8 xl:mx-0 xl:min-w-0 xl:flex-1 xl:basis-auto xl:border-t-0">
                  <div className="flex overflow-x-auto px-2 [scrollbar-width:none] sm:px-5 xl:px-0">
                    {w.nav.map((n, i) => (
                      <Link
                        key={i}
                        href={n.href}
                        className="inline-flex min-h-12 shrink-0 items-center whitespace-nowrap px-3 font-display text-lg/[1] font-normal uppercase tracking-wide transition-colors hover:bg-primary-700 xl:first:ms-auto"
                      >
                        {n.label}
                      </Link>
                    ))}
                  </div>
                </nav>
              </div>
            </header>
          )}
        </Business>
      )}
    </Words>
  )
}
