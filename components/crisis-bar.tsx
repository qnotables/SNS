export function CrisisBar() {
  return (
    <aside aria-label="Veterans Crisis Line" className="bg-navy text-cream">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-center gap-x-4 gap-y-1 px-5 py-2 text-center text-sm leading-6 sm:px-8">
        <span className="font-semibold">In crisis? Free, confidential help 24/7:</span>
        <span className="flex flex-wrap items-center justify-center gap-x-4">
          <a href="tel:988" className="font-semibold underline decoration-gold underline-offset-4 hover:text-cream/80">Dial 988, then press 1</a>
          <a href="sms:838255" className="font-semibold underline decoration-gold underline-offset-4 hover:text-cream/80">Text 838255</a>
          <a href="tel:911" className="font-semibold underline decoration-gold underline-offset-4 hover:text-cream/80">Emergency: 911</a>
        </span>
      </div>
    </aside>
  )
}
