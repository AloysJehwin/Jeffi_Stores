// label: The work's pictures with soft rounded corners in a calm mosaic on a pastel band, each name on a small white pill
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-accent-50 px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-4xl text-balance">{w.work_title}</h2>
              {w.work_lead && <p className="mx-auto mt-4 max-w-prose text-lg leading-relaxed text-secondary-900/90 text-pretty">{w.work_lead}</p>}
            </div>
            <Work limit={6} layout="mosaic" className="mt-10 gap-3 sm:gap-4 md:mt-14">
              {item => (
                <figure className="relative h-full min-h-0 overflow-hidden rounded-3xl bg-white">
                  <div className="absolute inset-0">
                    <Image src={item.image} alt={item.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" className="h-full w-full object-cover" />
                  </div>
                  {item.title && <figcaption aria-hidden="true" className="absolute bottom-3 start-3 max-w-[85%] line-clamp-2 break-words rounded-2xl bg-white px-3 py-1 text-xs font-semibold text-secondary-900 shadow-sm">{item.title}</figcaption>}
                  {item.link && (
                    <Link href={item.link} target="_blank" className="absolute inset-0 rounded-3xl">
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
