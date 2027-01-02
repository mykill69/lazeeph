import LogoLoader from './LogoLoader'
/**
 * Glass skeletons: frosted placeholders in the shape of what is loading, so the screen never jumps.
 * Screen readers hear one "Loading" instead of the shapes.
 */
const Bar = ({ className = '' }: { className?: string }) => <span className={`skel block ${className.includes('rounded') ? '' : 'rounded-[10px]'} ${className}`} />

function Wrap({ children, label = 'Loading', className = '' }: { children: React.ReactNode; label?: string; className?: string }) {
  return <div role="status" aria-label={label} aria-busy className="h-full"><div aria-hidden className={className}>{children}</div></div>
}

/** Store list rows (Kaon list): photo on the left, name and details on the right. */
export function StoreRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Wrap label="Loading stores" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="glass flex gap-3 rounded-2xl p-3">
          <Bar className="h-[92px] w-[92px] shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2 py-1">
            <Bar className="h-4 w-3/5" /><Bar className="h-3 w-2/5" /><Bar className="h-3 w-4/5" />
            <Bar className="mt-3 h-5 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </Wrap>
  )
}

/** Simple list rows (Activity, Inbox): round art, two lines, a value on the right. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Wrap className="glass divide-y divide-white/70 overflow-hidden rounded-2xl">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-4">
          <Bar className="h-11 w-11 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2"><Bar className="h-3.5 w-1/2" /><Bar className="h-3 w-3/4" /></div>
          <Bar className="h-4 w-12" />
        </div>
      ))}
    </Wrap>
  )
}

/** "Order from nearby" cards on the passenger home. */
export function StoreCardsSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <Wrap label="Loading stores" className="flex gap-3 overflow-hidden px-4">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="glass w-[150px] shrink-0 rounded-2xl p-2">
          <Bar className="aspect-[4/3] w-full rounded-xl" />
          <Bar className="mt-2 h-3.5 w-4/5" /><Bar className="mt-2 h-3 w-1/2" />
        </div>
      ))}
    </Wrap>
  )
}

/** A store page: cover, name, menu rows. */
export function StorePageSkeleton() {
  return (
    <Wrap label="Loading the store" className="skel-stage h-full overflow-hidden">
      <Bar className="h-48 w-full rounded-none" />
      <div className="glass relative -mt-6 mx-4 space-y-2 rounded-2xl p-4"><Bar className="h-5 w-3/5" /><Bar className="h-3 w-2/5" /><Bar className="h-3 w-4/5" /></div>
      <div className="space-y-3 p-4">
        <Bar className="h-4 w-24" />
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="glass flex gap-3 rounded-2xl p-3">
            <div className="flex-1 space-y-2"><Bar className="h-4 w-1/2" /><Bar className="h-3 w-4/5" /><Bar className="h-4 w-16" /></div>
            <Bar className="h-[88px] w-[88px] rounded-xl" />
          </div>
        ))}
      </div>
    </Wrap>
  )
}

/** One order or trip screen: a map area and a details sheet. */
export function DetailSkeleton() {
  return (
    <Wrap className="skel-stage flex h-full flex-col overflow-hidden">
      <Bar className="h-[42%] w-full rounded-none" />
      <div className="glass -mt-6 flex-1 space-y-3 rounded-t-3xl p-6">
        <Bar className="mx-auto h-1.5 w-10 rounded-full" />
        <Bar className="h-5 w-1/2" /><Bar className="h-3.5 w-3/4" />
        <div className="flex items-center gap-3 pt-2"><Bar className="h-12 w-12 rounded-full" /><div className="flex-1 space-y-2"><Bar className="h-3.5 w-2/5" /><Bar className="h-3 w-1/3" /></div></div>
        <Bar className="h-12 w-full rounded-2xl" /><Bar className="h-12 w-full rounded-2xl" />
      </div>
    </Wrap>
  )
}

function ConsoleBody({ header = true }: { header?: boolean }) {
  return <>
    {header && <div className="mb-6 flex items-center gap-3"><Bar className="h-6 w-48" /><span className="flex-1" /><Bar className="h-9 w-28 rounded-[10px]" /></div>}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="glass space-y-3 rounded-2xl p-4"><Bar className="h-3 w-1/2" /><Bar className="h-7 w-2/3" /><Bar className="h-2.5 w-1/3" /></div>)}
    </div>
    <div className="glass mt-6 overflow-hidden rounded-2xl">
      <div className="flex gap-4 border-b border-white/5 px-4 py-3">{Array.from({ length: 4 }, (_, i) => <Bar key={i} className="h-3 flex-1" />)}</div>
      {Array.from({ length: 6 }, (_, i) => <div key={i} className="flex items-center gap-4 border-b border-white/5 px-4 py-4 last:border-0"><Bar className="h-8 w-8 rounded-full" /><Bar className="h-3.5 flex-1" /><Bar className="h-3.5 flex-1" /><Bar className="h-5 w-16 rounded-full" /></div>)}
    </div>
  </>
}

/** Inside a console page while its numbers or table load. */
export function ConsoleSkeleton() {
  return <Wrap label="Loading" className="skel-night py-2"><ConsoleBody header={false} /></Wrap>
}

/** While city settings or an app's code load: the LazeePH logo loader, in the colours of the page that is opening. */
export function PathSkeleton() {
  const p = window.location.pathname
  const at = (x: string) => new RegExp(`/${x}(/|$)`).test(p)
  const partner = import.meta.env.VITE_APP_VARIANT === 'partner'
  const tone = at('admin') ? 'console' : at('drive') || at('rider') || (partner && !at('store')) ? 'night' : 'brand'
  return <LogoLoader tone={tone} label="Opening LazeePH" />
}
