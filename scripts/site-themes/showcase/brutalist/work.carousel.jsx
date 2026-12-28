// label: Work on a dark rail
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="border-b-4 border-secondary-900 bg-secondary-900 py-12 text-white md:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <header className="grid gap-6 md:grid-cols-12 md:items-end">
              <div className="md:col-span-8">
                <p className="inline-flex items-center gap-2 border-2 border-white bg-primary-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-secondary-900">
                  <Icon name="camera" size="sm" />
                  {w.label.gallery}
                </p>
                <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight text-white sm:text-5xl lg:text-6xl text-balance">{w.work_title}</h2>
              </div>
              <p className="border-s-4 border-primary-500 ps-4 text-base text-white/80 md:col-span-4 md:text-lg text-pretty">{w.work_lead}</p>
            </header>
            <div className="mt-8 border-t-2 border-dashed border-white/30 pt-10">
              <Work limit={12} layout="carousel" itemClassName="w-[88%] pb-4 pe-4 sm:w-[72%] lg:w-[52%]">
                {x => (
                  <figure className="relative">
                    <span aria-hidden="true" className="absolute inset-0 translate-x-2 translate-y-2 bg-primary-500" />
                    <div className="relative border-4 border-white bg-secondary-900">
                      <Image src={x.image} alt={x.title} aspect="4:3" fit="cover" sizes="(min-width: 1024px) 52vw, (min-width: 640px) 72vw, 88vw" />
                      <span className="absolute end-0 top-0 border-b-4 border-s-4 border-white bg-secondary-900 px-3 py-2 font-mono text-sm font-bold text-white">{x.number}</span>
                      {x.title && (
                        <figcaption className="absolute bottom-0 start-0 max-w-[85%] border-e-4 border-t-4 border-white bg-accent-500 px-4 py-3 text-secondary-900">
                          <span className="block break-words font-display text-base font-bold uppercase leading-tight sm:text-lg">{x.title}</span>
                        </figcaption>
                      )}
                    </div>
                    {x.link && (
                      <Link href={x.link} target="_blank" className="relative mt-4 inline-flex min-h-11 items-center gap-2 border-2 border-white px-4 py-2 font-mono text-sm font-bold uppercase tracking-widest text-white hover:bg-white hover:text-secondary-900 whitespace-nowrap">
                        {w.label.viewProject}
                        <Icon name="arrow-up-right" size="sm" />
                      </Link>
                    )}
                  </figure>
                )}
              </Work>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
