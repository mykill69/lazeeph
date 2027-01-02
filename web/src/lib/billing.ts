/** LazeePH fees and weekly bills: shared by the console, the Store app and the Rider app. */
export type LedgerSum = { jobs: number; earned: number; fees: number; kept: number }
export type LedgerEntry = {
  id: number; at: string; reference: string; type: 'store' | 'pabakal' | 'padala'; kind: 'store_commission' | 'job_fee'
  rider: { id: number; name: string | null; code: string | null } | null; store: string | null
  earned: number; rate: number; fee: number; statement: string | null; billed: boolean
  /** Part of LazeePH's fee covered by promo money LazeePH owed the rider (they owe only `fee`). */
  promo_credit?: number
}
export type Statement = {
  id: number; number: string; payer_type: 'merchant' | 'rider'; payer_id: number; payer_name: string
  period_start: string; period_end: string; jobs: number; gross: number; amount_due: number
  status: 'open' | 'overdue' | 'paid' | 'waived'; due_on: string; paid_at: string | null; payment_ref: string | null; note: string | null; settled_by: string | null
}
/** The rider job fees in words, e.g. "10% of each Pabakal fee (15% with more stores), up to ₱20; ... ₱5 per Kaon delivery". */
export const jobFees = (r: Rates) => [
  r.pabakal_cut && `${r.pabakal_cut.pct}% of each Pabakal fee (${r.pabakal_cut.multi_pct}% with more stores, up to ${peso(r.pabakal_cut.multi_cap ?? r.pabakal_cut.cap)}), ${r.pabakal_cut.min ? `at least ${peso(r.pabakal_cut.min)}, ` : ''}up to ${peso(r.pabakal_cut.cap)} with one store`,
  r.padala_cut && `${r.padala_cut.pct}% of each Padala fee, up to ${Object.values(r.padala_cut.cap).map(peso).join(' / ')} by size`,
  `${peso(r.job_fee)} per Kaon delivery`,
].filter(Boolean).join('; ')
const peso = (n: number) => `₱${Number.isInteger(n) ? n : n.toFixed(2)}`
export type Rates = { enabled: boolean; store_commission_pct: number; job_fee: number; job_fee_pabakal: number; job_fee_padala: number
  pabakal_cut?: { pct: number; multi_pct: number; min?: number; cap: number; multi_cap?: number } | null; padala_cut?: { pct: number; cap: Record<string, number> } | null; due_days: number; pause_when_overdue: boolean; pay_note: string }
export type Ledger = {
  range: { from: string; to: string }; totals: LedgerSum; this_week: LedgerSum
  entries: { data: LedgerEntry[]; current_page: number; last_page: number }
  statements: Statement[]; owing: number; overdue: boolean; on_hold: boolean; rates: Rates
  /** Rates the super admin approved for a later date (null when none). */
  next_rates?: (Pick<Rates, 'store_commission_pct' | 'job_fee' | 'job_fee_pabakal' | 'job_fee_padala'> & { effective_at: string }) | null
  /** Rider only: LazeePH promo discounts LazeePH still has to pay back. */
  promo_owed?: number
}

/** Pesos with centavos: fees are small, so ₱4.50 must not read as ₱5. */
export const php = (n?: number | null) => (n == null ? '—' : `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
export const TYPE_LABEL: Record<string, string> = { store: 'Kaon', pabakal: 'Pabakal', padala: 'Padala' }
export const STATUS_LABEL: Record<string, string> = { open: 'To pay', overdue: 'Overdue', paid: 'Paid', waived: 'Cancelled' }
export const shortDate = (d: string) => new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString([], { month: 'short', day: 'numeric' })
export const week = (s: { period_start: string; period_end: string }) => `${shortDate(s.period_start)} – ${shortDate(s.period_end)}`
