import { useEffect, useRef, useState } from 'react'
import type { Quote } from '../lib/livePrice'
import { fmtInt, signed } from '../lib/levels'

export interface Section {
  id: string
  label: string
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Price({ label, quote }: { label: string; quote: Quote | null }) {
  if (!quote) return null
  return (
    <span className="whitespace-nowrap">
      <span className="text-term-muted">{label}</span> <b>{fmtInt(quote.price)}</b>
      {quote.changePct != null && <span className={`ml-1 ${quote.changePct >= 0 ? 'text-term-green' : 'text-term-red'}`}>{signed(quote.changePct)}%</span>}
    </span>
  )
}

/** Sticky strip with the current prices and jumps to each section of the page. */
export function SectionNav({ sections, nq, es }: { sections: Section[]; nq: Quote | null; es: Quote | null }) {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' })
  // the header already shows the prices; repeat them only once it has scrolled away
  const top = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (!top.current) return
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 0))
    io.observe(top.current)
    return () => io.disconnect()
  }, [])
  return (
    <>
    <div ref={top} className="h-px" />
    <div className="sticky top-0 z-40 -mx-3 md:-mx-4 px-3 md:px-4 py-1.5 mb-2 bg-term-bg border-b border-term-border flex flex-col md:flex-row md:items-center gap-x-5 gap-y-1">
      {stuck && (
        <div className="flex gap-4 text-[12px] tabular-nums">
          <Price label="NQ" quote={nq} />
          <Price label="ES" quote={es} />
        </div>
      )}
      <nav aria-label="Secções" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => go(s.id)}
            className="shrink-0 px-2 py-1.5 md:py-0.5 border border-term-border text-[11px] text-term-muted hover:text-term-text hover:border-term-amber"
          >
            {s.label}
          </button>
        ))}
      </nav>
    </div>
    </>
  )
}
