// label: Pictures of the work as a photo spread, each with a caption under it
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-surface py-16 text-secondary-900 md:py-24">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <header className="max-w-3xl">
              <h2 className="break-words font-display text-4xl font-normal leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl text-balance">{w.work_title}</h2>
              {w.work_lead && <p className="mt-5 max-w-prose font-display text-xl italic leading-snug text-secondary-900/90 text-pretty">{w.work_lead}</p>}
            </header>
            <Work limit={7} layout="mosaic" className="mt-10 md:mt-14">
              {item => (
                <figure className="relative flex h-full min-h-0 flex-col">
                  <div className="relative min-h-0 flex-1 overflow-hidden bg-primary-50">
                    <div className="absolute inset-0">
                      <Image src={item.image} alt={item.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 50vw, 100vw" className="h-full w-full object-cover" />
                    </div>
                  </div>
                  {item.title && <figcaption className="mt-2 line-clamp-2 break-words text-xs leading-4 text-secondary-900/90">{item.title}</figcaption>}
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
