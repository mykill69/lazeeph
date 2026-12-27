export const km = (m?: number | null) => (m == null ? '—' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)
export const mins = (s?: number | null) => (s == null ? '—' : `${Math.max(1, Math.round(s / 60))} min`)
export const peso = (n?: number | null) => (n == null ? '—' : `₱${Math.round(n)}`)
export const time = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—')
export const dateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')
export const ago = (iso?: string | null) => {
  if (!iso) return '—'
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `${Math.max(0, s)}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
export const initials = (name?: string | null) => (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

export const BOOKING_LABEL: Record<string, string> = {
  scheduled: 'Booked ahead', pending: 'Waiting for driver', accepted: 'Driver accepted', driver_arriving: 'Driver on the way', arrived: 'Driver has arrived',
  in_progress: 'On trip', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Declined', expired: 'Expired',
}
export const SOS_LABEL: Record<string, string> = {
  new: 'New', acknowledged: 'Acknowledged', assigned: 'Assigned', responding: 'Responding', resolved: 'Resolved', closed: 'Closed',
}

/** "1 passenger", "3 passengers · 1 student/senior/PWD" */
export const partyLabel = (p?: { regular: number; discounted: number } | null) => {
  if (!p) return '1 passenger'
  const n = p.regular + p.discounted
  return `${n} passenger${n === 1 ? '' : 's'}${p.discounted ? ` · ${p.discounted} student/senior/PWD` : ''}`
}
