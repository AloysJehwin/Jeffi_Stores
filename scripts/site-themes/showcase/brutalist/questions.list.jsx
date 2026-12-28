// label: Questions in a heavy frame
// needs:
export default function Section() {
  return (
    <Words>
      {w => (
        <section id="faq" className="border-b-4 border-secondary-900 bg-primary-50 py-12 text-secondary-900 md:py-20">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <header className="lg:col-span-4">
              <p className="inline-flex items-center gap-2 border-2 border-secondary-900 bg-accent-500 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest">{w.label.questions}</p>
              <h2 className="mt-5 font-display text-4xl font-bold uppercase leading-none tracking-tight sm:text-5xl text-balance">{w.questions_title}</h2>
              <p className="mt-5 border-s-4 border-secondary-900 ps-4 text-base text-pretty">{w.questions_lead}</p>
            </header>
            <div className="relative self-start lg:col-span-8">
              <span aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 bg-secondary-900" />
              <div className="relative border-4 border-secondary-900 bg-white px-4 sm:px-6">
                <Accordion defaultOpen>
                  <Faqs>
                    {f => (
                      <AccordionItem title={f.question}>
                        <p className="pb-2 text-base text-pretty">{f.answer}</p>
                      </AccordionItem>
                    )}
                  </Faqs>
                </Accordion>
              </div>
            </div>
          </div>
        </section>
      )}
    </Words>
  )
}
