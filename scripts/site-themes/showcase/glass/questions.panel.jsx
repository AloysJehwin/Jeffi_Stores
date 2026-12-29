// label: Questions in a glass panel
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="relative isolate overflow-hidden bg-surface py-16 md:py-28">
          <div aria-hidden="true" className="absolute -start-24 top-0 -z-10 h-72 w-72 rounded-full bg-primary-300/40 blur-3xl md:h-[28rem] md:w-[28rem]" />
          <div aria-hidden="true" className="absolute -end-24 bottom-10 -z-10 h-72 w-72 rounded-full bg-accent-300/40 blur-3xl md:h-[26rem] md:w-[26rem]" />
          <div className="mx-auto w-full max-w-3xl px-5 sm:px-8">
            <header className="flex flex-col items-center text-center">
              <h2 className="font-display text-3xl font-bold tracking-tight text-secondary-900 sm:text-4xl lg:text-5xl text-balance">{w.questions_title}</h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-secondary-700 md:text-lg text-pretty">{w.questions_lead}</p>
            </header>
            <div className="mt-10 rounded-3xl border border-white/70 bg-white/60 p-3 shadow-lg shadow-primary-900/10 backdrop-blur-xl sm:p-6 md:mt-14">
              <Accordion defaultOpen>
                <Faqs>
                  {f => (
                    <AccordionItem title={f.question}>
                      <p className="pb-2 text-base leading-relaxed text-secondary-700 text-pretty">{f.answer}</p>
                    </AccordionItem>
                  )}
                </Faqs>
              </Accordion>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
