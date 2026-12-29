// label: A tight wall of the work's pictures, the first large, each name on a small dark badge
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-surface px-4 py-12 text-secondary-900 sm:px-6 md:py-16">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="break-words font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl text-balance">{w.work_title}</h2>
              {w.work_lead && <p className="max-w-prose text-base leading-relaxed text-secondary-900/90 text-pretty">{w.work_lead}</p>}
            </div>
            <Work limit={8} layout="mosaic" className="mt-8 gap-2 sm:gap-3">
              {item => (
                <figure className="relative h-full min-h-0 overflow-hidden rounded-md bg-primary-50">
                  <div className="absolute inset-0">
                    <Image src={item.image} alt={item.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" className="h-full w-full object-cover" />
                  </div>
                  {item.title && <figcaption aria-hidden="true" className="absolute bottom-2 start-2 max-w-[85%] line-clamp-2 break-words rounded bg-secondary-900 px-2 py-1 text-xs font-semibold text-white">{item.title}</figcaption>}
                  {item.link && (
                    <Link href={item.link} target="_blank" className="absolute inset-0 rounded-md">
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
