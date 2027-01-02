// iLista, the personal organizer: shared types and small helpers. The server owns dates (in the user's time zone),
// reminders and money totals; these only shape and format what it returns.

export type Kind = 'task' | 'bill' | 'event'
export type Recur = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'

export type Task = {
  id: number; kind: Kind; title: string; notes: string | null; category: string; tags: string[]; priority: 0 | 1 | 2 | 3; all_day: boolean
  due_at: string | null; due_date: string | null; due_time: string | null; remind: number[]; recur: Recur | null; recur_until: string | null; nag: boolean
  amount: number | null; list_id: number | null; parent_id: number | null; done: boolean; done_at: string | null; overdue: boolean
  steps: { id: number; title: string; done: boolean }[] | null; updated_at: string
}

export type Item = { id: number; name: string; qty: number | null; unit: string | null; price: number | null; note: string | null; done: boolean; position: number }
export type Store = { name: string; address: string | null; lat: number; lng: number }
export type List = {
  id: number; name: string; kind: 'shopping' | 'checklist'; note: string | null; color: string | null; store: Store | null
  buy_at: string | null; used_at: string | null; used_order_id: number | null; archived: boolean
  total: number; done: number; estimate: number | null; spent: number | null; items: Item[] | null; updated_at: string; due?: boolean
}

export type Prefs = {
  tz: string; push: boolean; push_details: boolean; summary: boolean; summary_at: string; quiet_from: string | null; quiet_to: string | null
  nag_hours: number; muted: string[]; categories: string[]; all_categories: string[]; ai: boolean; ai_available: boolean
}

export const PRIORITY = ['Low', 'Normal', 'High', 'Urgent'] as const
export const KIND_LABEL: Record<Kind, string> = { task: 'Task', bill: 'Bill', event: 'Appointment' }
export const RECUR_LABEL: Record<Recur, string> = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' }
export const OFFSETS: { m: number; label: string }[] = [
  { m: 0, label: 'At the time' }, { m: 5, label: '5 min before' }, { m: 15, label: '15 min before' }, { m: 30, label: '30 min before' },
  { m: 60, label: '1 hour before' }, { m: 120, label: '2 hours before' }, { m: 1440, label: '1 day before' }, { m: 2880, label: '2 days before' }, { m: 10080, label: '1 week before' },
]
export const SNOOZE = [5, 10, 30, 60] as const

/** ₱1,234.50 (money in iLista keeps centavos, unlike fares). */
export const money = (n?: number | null) => (n == null ? '—' : `₱${n.toLocaleString('en-PH', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`)

/** "2 kg Rice (the red one)": one shopping-list item as a line of text (Pabakal's "What to buy"). */
export const itemLine = (i: Pick<Item, 'name' | 'qty' | 'unit' | 'note'>) =>
  `${i.qty != null ? `${+i.qty} ` : ''}${i.unit ? `${i.unit} ` : ''}${i.name}${i.note ? ` (${i.note})` : ''}`

/** Today as YYYY-MM-DD on this phone's clock. */
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "Today 5:00 PM", "Tomorrow", "Fri, Jan 8 · 9:00 AM" from the server's local date and time. */
export function whenLabel(date: string | null, time: string | null, today = todayKey()) {
  if (!date) return 'No date'
  const d = new Date(`${date}T00:00:00`)
  const diff = Math.round((d.getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000)
  const day = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  if (!time) return day
  const [h, m] = time.split(':').map(Number)
  return `${day} · ${new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}
