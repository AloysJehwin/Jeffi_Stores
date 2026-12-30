// label: Three reasons in staggered rounded blobs of different sizes and tints
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section className="bg-primary-50 px-5 py-20 sm:px-8 md:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="max-w-2xl font-display text-4xl font-bold leading-tight tracking-tight text-secondary-900 text-balance break-words md:text-5xl">{w.why_title}</h2>
            <div className="mt-12 flex flex-col gap-5 md:mt-16 lg:flex-row lg:items-start lg:gap-6">
              <div className="relative rounded-[2.5rem] bg-white p-8 shadow-lg shadow-primary-900/10 sm:p-10 lg:w-[42%] lg:rounded-[3rem] lg:p-12">
                <span aria-hidden="true" className="absolute -top-3 end-8 h-8 w-8 rounded-full bg-accent-400 lg:h-10 lg:w-10" />
                <h3 className="font-display text-3xl font-bold leading-tight text-secondary-900 text-balance break-words md:text-4xl">{w.why1_title}</h3>
                <p className="mt-4 max-w-prose text-lg text-secondary-900/80 text-pretty">{w.why1_text}</p>
              </div>
              <div className="ms-6 rounded-[2rem] bg-accent-400 p-7 shadow-lg shadow-primary-900/10 sm:ms-[14%] sm:p-8 lg:ms-0 lg:mt-24 lg:w-[31%] lg:rounded-[2.5rem]">
                <h3 className="font-display text-2xl font-bold leading-tight text-secondary-900 text-balance break-words">{w.why2_title}</h3>
                <p className="mt-3 text-base text-secondary-900/90 text-pretty">{w.why2_text}</p>
              </div>
              <div className="me-6 rounded-[2rem] bg-primary-700 p-7 shadow-lg shadow-primary-900/20 sm:me-[20%] sm:p-8 lg:me-0 lg:mt-8 lg:w-[27%]">
                <h3 className="font-display text-2xl font-bold leading-tight text-white text-balance break-words">{w.why3_title}</h3>
                <p className="mt-3 text-base text-white text-pretty">{w.why3_text}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
