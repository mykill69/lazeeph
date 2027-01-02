// iLista: the personal organizer inside the passenger app. Tasks, lists, calendar, money and notes, with reminders
// the SERVER sends (so they arrive with the app closed). Built on the screen kit (components/screen.tsx): a glass
// top bar with a large title, flat cards, a floating glass tab bar, one solid "Add" button.
import { createContext, lazy, Suspense, useCallback, useContext, useState, type ReactNode } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Modal, Toast } from '../../components/ui'
import { ListSkeleton } from '../../components/Skeleton'
import { IconCalendar, IconCheck, IconFile, IconHome, IconList, IconNote, IconPlus, IconReceipt, IconSettings, IconSparkle, IconWallet } from '../../components/icons'
import { Card, EmptyState, Section, Segmented, ServiceHero, TopBar, useScrolled } from '../../components/screen'
import { ArtIlista } from '../../components/illustrations'
import { api } from '../../lib/api'

const Today = lazy(() => import('./Today'))
const Tasks = lazy(() => import('./Tasks'))
const TaskDetail = lazy(() => import('./TaskDetail'))
const Lists = lazy(() => import('./Lists'))
const ListDetail = lazy(() => import('./ListDetail'))
const Calendar = lazy(() => import('./Calendar'))
const Money = lazy(() => import('./Money'))
const Notes = lazy(() => import('./Notes'))
const Settings = lazy(() => import('./Settings'))
const Assistant = lazy(() => import('./Assistant'))

/** Calls /passenger/ilista/... as the signed-in passenger. */
export const il = <T,>(path: string, opts: { method?: string; body?: unknown } = {}) =>
  api<T>(`/passenger/ilista${path}`, { scope: 'passenger', ...opts } as any)

type Ctx = {
  toast: (text: ReactNode, action?: { label: string; onClick: () => void }) => void
  add: (what: AddKind, preset?: Record<string, unknown>) => void
  bump: () => void   // something changed: screens that show it reload
  stamp: number
  name: string      // the passenger's first name, for the greeting
}
export type AddKind = 'task' | 'bill' | 'event' | 'list' | 'note' | 'expense'
const IlCtx = createContext<Ctx>({ toast: () => {}, add: () => {}, bump: () => {}, stamp: 0, name: '' })
export const useIl = () => useContext(IlCtx)

// The forms live with their screens; the shell only opens them.
const TaskForm = lazy(() => import('./TaskForm'))
const ListForm = lazy(() => import('./ListForm'))
const NoteForm = lazy(() => import('./NoteForm'))
const MoneyForm = lazy(() => import('./MoneyForm'))

const TABS = [
  ['', 'Today', IconHome], ['tasks', 'Tasks', IconCheck], ['lists', 'Lists', IconList],
  ['calendar', 'Calendar', IconCalendar], ['money', 'Money', IconWallet], ['notes', 'Notes', IconNote],
] as const
const TITLE: Record<string, string> = { '': 'Today', tasks: 'Tasks', lists: 'Lists', calendar: 'Calendar', money: 'Money', notes: 'Notes', settings: 'Settings', assistant: 'Assistant' }

export default function ILista({ name = '' }: { name?: string }) {
  const nav = useNavigate()
  const path = useLocation().pathname.replace(/^\/ride\/ilista\/?/, '').replace(/\/$/, '')
  const seg = path.split('/')[0]
  const detail = path.includes('/')                          // tasks/12, lists/4
  const sub = detail || seg === 'settings' || seg === 'assistant'
  const { ref, scrolled } = useScrolled(sub ? 48 : 150)
  const [toast, setToast] = useState<{ text: ReactNode; action?: { label: string; onClick: () => void } } | null>(null)
  const [adding, setAdding] = useState<{ kind: AddKind; preset?: Record<string, unknown> } | null>(null)
  const [picker, setPicker] = useState(false)
  const [stamp, setStamp] = useState(0)
  const ctx: Ctx = {
    toast: useCallback((text, action) => setToast({ text, action }), []),
    add: useCallback((kind, preset) => { setPicker(false); setAdding({ kind, preset }) }, []),
    bump: useCallback(() => setStamp((s) => s + 1), []),
    stamp,
    name: name.trim().split(/\s+/)[0] ?? '',
  }
  const saved = (text: string) => { setAdding(null); setStamp((s) => s + 1); setToast({ text }) }
  const back = detail ? `/ride/ilista/${seg}` : sub ? '/ride/ilista' : '/ride'
  const barTitle = detail ? (seg === 'tasks' ? 'Details' : 'List') : seg === '' ? 'iLista' : TITLE[seg] ?? 'iLista'

  return (
    <IlCtx.Provider value={ctx}>
      <div className="screen-in flex h-full flex-col bg-paper">
        <main ref={ref as any} className={`min-h-0 flex-1 overflow-y-auto ${sub ? 'pb-8' : 'pb-32'}`}>
          {sub
            ? <TopBar title={barTitle} compact={scrolled} onBack={() => nav(back)} backLabel="Back" />
            : <ServiceHero title={seg === '' ? 'iLista' : TITLE[seg] ?? 'iLista'} onBack={() => nav(back)} scrolled={scrolled} flat={seg !== ''}
                line={heroLine(seg, ctx.name)} art={<ArtIlista size={seg === '' ? 112 : 96} />}
                actions={[
                  { label: 'Assistant', icon: <IconSparkle size={22} />, onClick: () => nav('/ride/ilista/assistant') },
                  { label: 'iLista settings', icon: <IconSettings size={22} />, onClick: () => nav('/ride/ilista/settings') },
                  { label: 'Add to iLista', icon: <IconPlus size={24} />, onClick: () => setPicker(true), primary: true },
                ]} />}
          <Suspense fallback={<div className="px-4 pt-4"><ListSkeleton rows={5} /></div>}>
            <Routes>
              <Route index element={<Today />} />
              <Route path="tasks" element={<Tasks />} />
              <Route path="tasks/:id" element={<TaskDetail />} />
              <Route path="lists" element={<Lists />} />
              <Route path="lists/:id" element={<ListDetail />} />
              <Route path="calendar" element={<Calendar />} />
              <Route path="money" element={<Money />} />
              <Route path="notes" element={<Notes />} />
              <Route path="settings" element={<Settings />} />
              <Route path="assistant" element={<Assistant />} />
            </Routes>
          </Suspense>
        </main>

        {/* The sections: a floating glass tab bar. Hidden on pushed screens (details, settings, assistant). */}
        {!sub && (
          <nav aria-label="iLista sections" className="hide-on-kb liquid fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 grid grid-cols-6 rounded-[28px] p-1">
            {TABS.map(([to, label, Icon]) => (
              <NavLink key={to} to={to ? `/ride/ilista/${to}` : '/ride/ilista'} end={!to}
                className={({ isActive }) => `flex min-h-[56px] flex-col items-center justify-center rounded-[24px] transition-colors ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-3 hover:text-ink'}`}>
                <Icon size={22} /><span className="t-caption font-semibold">{label}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>

      <Modal open={picker} onClose={() => setPicker(false)} title="Add to iLista">
        <div className="grid grid-cols-3 gap-2">
          <AddTile icon={<IconCheck size={24} />} label="Task" onClick={() => ctx.add('task')} />
          <AddTile icon={<IconList size={24} />} label="List" onClick={() => ctx.add('list')} />
          <AddTile icon={<IconReceipt size={24} />} label="Expense" onClick={() => ctx.add('expense')} />
          <AddTile icon={<IconWallet size={24} />} label="Bill" onClick={() => ctx.add('bill')} />
          <AddTile icon={<IconCalendar size={24} />} label="Appointment" onClick={() => ctx.add('event')} />
          <AddTile icon={<IconFile size={24} />} label="Note" onClick={() => ctx.add('note')} />
        </div>
      </Modal>

      <Suspense fallback={null}>
        {adding && ['task', 'bill', 'event'].includes(adding.kind) && <TaskForm kind={adding.kind as 'task'} preset={adding.preset} onClose={() => setAdding(null)} onSaved={() => saved('Saved. We will remind you.')} />}
        {adding?.kind === 'list' && <ListForm preset={adding.preset} onClose={() => setAdding(null)} onSaved={(id) => { saved('List created'); nav(`/ride/ilista/lists/${id}`) }} />}
        {adding?.kind === 'note' && <NoteForm onClose={() => setAdding(null)} onSaved={() => saved('Note saved')} />}
        {adding?.kind === 'expense' && <MoneyForm preset={adding.preset} onClose={() => setAdding(null)} onSaved={() => saved('Added')} />}
      </Suspense>
      <Toast message={toast?.text ?? null} action={toast?.action} onDone={() => setToast(null)} />
    </IlCtx.Provider>
  )
}

/** Lazee's line in the header, one per section, with the passenger's first name. */
function heroLine(seg: string, name: string) {
  const n = name ? `, ${name}` : ''
  const h = new Date().getHours()
  switch (seg) {
    case '': return <>{h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}{n}! Here is your day.</>
    case 'tasks': return <>What shall we get done{n}?</>
    case 'lists': return <>What do we need to buy{n}?</>
    case 'calendar': return <>Here is what is coming up{n}.</>
    case 'money': return <>Let us keep your budget on track{n}.</>
    case 'notes': return <>Anything to remember{n}?</>
    default: return <>Hi{n}!</>
  }
}

function AddTile({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex min-h-[96px] flex-col items-center justify-center gap-2 rounded-[20px] bg-white p-2 t-body font-semibold text-ink ring-1 ring-inset ring-line active:scale-[.98]">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-50 text-brand-700">{icon}</span>{label}
    </button>
  )
}

/** A section with an optional heading and text action, holding one flat card. The one container used across iLista. */
export function Panel({ title, action, children, className = '', flush = false }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`mt-5 ${className}`}>
      {(title || action) && <div className="mb-2 flex min-h-[32px] items-center justify-between gap-4 px-4">{title && <h2 className="t-headline text-ink">{title}</h2>}{action}</div>}
      <Card inset={!flush}>{children}</Card>
    </section>
  )
}
export { Section }

/** A text action for a Panel heading (44 px tall). */
export function PanelAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" className="-mr-2 flex min-h-[44px] items-center gap-2 px-2 t-body font-semibold text-brand-700" onClick={onClick}>{children}</button>
}

/** The empty state. */
export function Empty({ text, cta, onClick, title, art }: { text: string; cta?: string; onClick?: () => void; title?: string; art?: ReactNode }) {
  return <EmptyState text={text} cta={cta} onClick={onClick} title={title} art={art} />
}

/** The segmented filter used inside iLista screens. */
export function Filters<T extends string>({ value, onChange, options, label = 'Filter' }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[]; label?: string }) {
  return <Segmented value={value} onChange={onChange} options={options} label={label} />
}
