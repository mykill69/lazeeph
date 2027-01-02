import { useState } from 'react'
import type { Promo } from '../../lib/food'
import { act, apost, change, ErrorNote, PageHead, Pill, swap, useLoad } from './aui'
import DataTable, { type Col } from './DataTable'

type AdminPromo = Promo & { owner_type: 'store'; delivered_uses: number; discount_given: number }
const money = (n: number) => `₱${Math.round(n).toLocaleString()}`

/**
 * Business office: every promo stores run in the city. Stores fund their own discounts
 * (the platform pays nothing); the office can switch off a promo that is misleading or abused.
 */
export function Promos() {
  const [live, setLive] = useState(true)
  const { data, error, reload, setData } = useLoad<{ promos: AdminPromo[] }>(`/admin/promos${live ? '?status=live' : ''}`)
  const suspend = async (p: AdminPromo, on: boolean) => {
    const note = on ? prompt(`Switch off “${p.title}” by ${p.owner}? The owner sees this reason and can't switch it back on:`) : null
    if (on && !note) return
    void act(() => apost(`/admin/promos/${p.id}/suspend`, { suspend: on, note }), { done: on ? `“${p.title}” switched off` : `“${p.title}” is allowed again`, after: reload,
      apply: () => change(setData, (d) => ({ ...d, promos: swap(d.promos, p.id, (on ? { suspended_note: note, live: false } : { suspended_note: null }) as Partial<AdminPromo>) })) })
  }
  const status = (p: AdminPromo) => (p.suspended_note ? 'Switched off' : p.live ? 'Live' : p.active ? 'Not live' : 'Off')
  const cols: Col<AdminPromo>[] = [
    { key: 'promo', label: 'Promo', sort: (p) => p.title, text: (p) => `${p.title} ${p.code ?? ''}`,
      render: (p) => <><p className="font-semibold text-white">{p.title}</p><p className="font-mono text-xs text-console-mute">{p.kind === 'referral' ? 'Referral reward' : p.code}</p></> },
    { key: 'owner', label: 'Store', sort: (p) => p.owner, text: (p) => p.owner ?? '', render: (p) => p.owner },
    { key: 'discount', label: 'Discount', text: (p) => p.summary,
      render: (p) => <>{p.summary}{p.kind === 'referral' && p.reward_value ? <p className="text-xs text-console-mute">referrer gets {money(p.reward_value)}</p> : null}</> },
    { key: 'used', label: 'Used', sort: (p) => p.uses_count ?? 0, className: 'tabular-nums',
      render: (p) => <>{p.uses_count ?? 0}{p.max_uses ? ` / ${p.max_uses}` : ''}<p className="text-xs text-console-mute">{p.delivered_uses} delivered</p></> },
    { key: 'given', label: 'Given away', sort: (p) => p.discount_given, className: 'tabular-nums', render: (p) => money(p.discount_given) },
    { key: 'status', label: 'Status', sort: status,
      render: (p) => p.suspended_note ? <><Pill tone="red">Switched off</Pill><p className="mt-1 max-w-[200px] truncate text-xs text-console-mute" title={p.suspended_note}>{p.suspended_note}</p></> : <Pill tone={p.live ? 'green' : 'slate'}>{status(p)}</Pill> },
    { key: 'act', label: '', align: 'right',
      render: (p) => p.suspended_note
        ? <button className="c-btn-ghost" onClick={() => suspend(p, false)}>Lift</button>
        : <button className="c-btn-ghost" onClick={() => suspend(p, true)}>Switch off</button> },
  ]
  return (
    <>
      <PageHead title="Promos and referrals" subtitle="Run and paid for by stores" />
      <ErrorNote error={error} />
      <DataTable<AdminPromo> title="Promos" rows={data?.promos ?? null} resetKey={String(live)} rowKey={(p) => p.id} columns={cols} searchPlaceholder="Search promo, code or store"
        filters={<>{[true, false].map((v) => <button key={String(v)} className={`c-tab ${live === v ? 'c-tab-on' : ''}`} onClick={() => setLive(v)}>{v ? 'Switched on' : 'All'}</button>)}</>} />
    </>
  )
}

