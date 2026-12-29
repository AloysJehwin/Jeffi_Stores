// label: Pictures of the work in a tight wall of hard-edged tiles of mixed sizes on a dark band, each title on a loud strip along the tile's foot; the rows always close
// needs: work3
// facts:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-secondary-900 px-5 py-16 text-white sm:px-8 md:py-24">
          <div className="mx-auto max-w-7xl">
            <header className="max-w-4xl">
              <h2 className="break-words font-display text-5xl/[0.9] font-normal uppercase tracking-tight text-accent-400 sm:text-6xl/[0.9] lg:text-7xl/[0.88] text-balance">{w.work_title}</h2>
              {w.work_lead && <p className="mt-5 max-w-prose text-lg leading-relaxed text-white/90 text-pretty">{w.work_lead}</p>}
            </header>
            <Work limit={7} layout="mosaic" className="mt-10 gap-1 sm:gap-1.5 md:mt-14">
              {item => (
                <figure className="relative flex h-full min-h-0 flex-col bg-primary-700">
                  <div className="relative min-h-0 flex-1 overflow-hidden">
                    <div className="absolute inset-0">
                      <Image src={item.image} alt={item.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 50vw, 100vw" className="h-full w-full object-cover" />
                    </div>
                  </div>
                  {item.title && <figcaption aria-hidden="true" className="line-clamp-2 break-words bg-accent-400 px-3 py-2 font-display text-base/[1.1] font-normal uppercase tracking-wide text-secondary-900 sm:px-4 sm:text-lg/[1.1]">{item.title}</figcaption>}
                  {item.link && (
                    <Link href={item.link} target="_blank" className="absolute inset-0">
                      <span className="sr-only">{w.label.viewProject}</span>
                    </Link>
                  )}
                </figure>
              )}
            </Work>
          </div>
        </section>
      )}
    </Words>
  )
}
