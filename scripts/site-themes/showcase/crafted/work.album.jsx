// label: Pictures of the work as prints in an album, each on its white mount with the caption in italic under it
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-surface px-5 py-16 text-secondary-900 sm:px-8 md:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="break-words font-display text-4xl font-medium leading-tight tracking-tight sm:text-5xl text-balance">{w.work_title}</h2>
              {w.work_lead && <p className="mt-4 max-w-prose font-display text-xl italic leading-snug text-secondary-900/90 text-pretty">{w.work_lead}</p>}
            </div>
            <Work limit={6} layout="mosaic" className="mt-10 md:mt-14">
              {item => (
                <figure className="relative flex h-full min-h-0 flex-col rounded-lg bg-white p-2 pb-3 shadow-md shadow-secondary-900/10 ring-1 ring-primary-700/10 sm:p-3">
                  <div className="relative min-h-0 flex-1 overflow-hidden rounded bg-primary-50">
                    <div className="absolute inset-0">
                      <Image src={item.image} alt={item.title} aspect="auto" fit="cover" sizes="(min-width: 1024px) 40vw, 100vw" className="h-full w-full object-cover" />
                    </div>
                  </div>
                  {item.title && <figcaption className="mt-2 line-clamp-2 break-words px-1 font-display text-sm italic leading-5 text-secondary-900/90">{item.title}</figcaption>}
                  {item.link && (
                    <Link href={item.link} target="_blank" className="absolute inset-0 rounded-lg">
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
