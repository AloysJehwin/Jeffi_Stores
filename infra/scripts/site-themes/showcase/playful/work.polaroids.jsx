// label: Pictures of the work as taped, tilted instant photos with a caption strip
// needs: work3
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="work" className="bg-accent-100 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-4xl">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.work_title}</h2>
              <p className="mx-auto mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.work_lead}</p>
            </div>
            <Work limit={6} className="mt-14 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-8 sm:gap-y-12 md:mt-16 lg:gap-x-12 lg:gap-y-16">
              {item => (
                <figure className="relative -rotate-2 rounded-2xl bg-white p-2 pb-3 shadow-xl shadow-primary-900/15 even:rotate-2 last:odd:col-span-2 last:odd:w-1/2 last:odd:justify-self-center sm:p-3 sm:pb-4 lg:even:translate-y-8">
                  <span aria-hidden="true" className="absolute inset-x-0 -top-3 z-10 mx-auto h-6 w-16 rotate-3 rounded bg-accent-400/70 sm:w-20" />
                  <Image src={item.image} alt={item.title} aspect="1:1" sizes="(min-width: 768px) 420px, 45vw" className="rounded-xl" />
                  {(item.title || item.link) && (
                    <figcaption className="mt-2 px-1 text-center sm:mt-3">
                      {item.title && <span className="block font-display text-sm font-bold leading-snug text-secondary-900 break-words sm:text-lg">{item.title}</span>}
                      {item.link && (
                        <Link href={item.link} target="_blank" className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary-700 underline decoration-2 underline-offset-4">
                          {w.label.viewProject}
                          <Icon name="arrow-up-right" size="xs" />
                        </Link>
                      )}
                    </figcaption>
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
