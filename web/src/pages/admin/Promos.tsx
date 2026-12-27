import { useState } from 'react'
import PromoManager from '../../components/PromoManager'
import type { Promo } from '../../lib/food'
import { ErrorNote, Loading, PageHead, Pill, Table, apost, useLoad } from './aui'

type AdminPromo = Promo & { owner_type: 'store' | 'rider_group'; delivered_uses: number; discount_given: number }
const money = (n: number) => `₱${Math.round(n).toLocaleString()}`

/**
 * Business office: every promo stores and rider groups run in the city. Owners fund their own discounts
 * (the platform pays nothing); the office can switch off a promo that is misleading or abused.
 */
export function Promos() {
  const [live, setLive] = useState(true)
  const { data, error, reload } = useLoad<{ promos: AdminPromo[] }>(`/admin/promos${live ? '?status=live' : ''}`)
  const [err, setErr] = useState<string | null>(null)
  const suspend = async (p: AdminPromo, on: boolean) => {
    const note = on ? prompt(`Switch off “${p.title}” by ${p.owner}? The owner sees this reason and can't switch it back on:`) : null
    if (on && !note) return
    try { await apost(`/admin/promos/${p.id}/suspend`, { suspend: on, note }); reload() } catch (e: any) { setErr(e.message) }
  }
  return (
    <>
      <PageHead title="Promos and referrals" subtitle="Run and paid for by stores and rider groups"
        actions={<>{[true, false].map((v) => <button key={String(v)} className={`c-tab ${live === v ? 'c-tab-on' : ''}`} onClick={() => setLive(v)}>{v ? 'Switched on' : 'All'}</button>)}</>} />
      <ErrorNote error={error ?? err} />
      {!data ? <Loading /> : (
        <div className="c-panel overflow-hidden">
          <Table head={['Promo', 'Run by', 'Discount', 'Used', 'Given away', 'Status', '']} empty={!data.promos.length}>
            {data.promos.map((p) => (
              <tr key={p.id}>
                <td className="c-td"><p className="font-semibold text-white">{p.title}</p><p className="font-mono text-xs text-console-mute">{p.kind === 'referral' ? 'Referral reward' : p.code}</p></td>
                <td className="c-td"><Pill tone={p.owner_type === 'store' ? 'sky' : 'violet'}>{p.owner_type === 'store' ? 'Store' : 'Rider group'}</Pill> {p.owner}</td>
                <td className="c-td">{p.summary}{p.kind === 'referral' && p.reward_value ? <p className="text-xs text-console-mute">referrer gets {money(p.reward_value)}</p> : null}</td>
                <td className="c-td tabular-nums">{p.uses_count ?? 0}{p.max_uses ? ` / ${p.max_uses}` : ''}<p className="text-xs text-console-mute">{p.delivered_uses} delivered</p></td>
                <td className="c-td tabular-nums">{money(p.discount_given)}</td>
                <td className="c-td">{p.suspended_note ? <><Pill tone="red">Switched off</Pill><p className="mt-1 max-w-[200px] truncate text-xs text-console-mute" title={p.suspended_note}>{p.suspended_note}</p></> : <Pill tone={p.live ? 'green' : 'slate'}>{p.live ? 'Live' : p.active ? 'Not live' : 'Off'}</Pill>}</td>
                <td className="c-td text-right">{p.suspended_note
                  ? <button className="c-btn-ghost" onClick={() => suspend(p, false)}>Lift</button>
                  : <button className="c-btn-ghost" onClick={() => suspend(p, true)}>Switch off</button>}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </>
  )
}

/** Rider group owner: promos on the delivery fee, paid by the group. */
export function GroupPromos() {
  return (
    <>
      <PageHead title="Promos" subtitle="Discounts on your group's Pabakal and Padala delivery fees" />
      <PromoManager path="/admin/my-group/promos" scope="admin" owner="group" dark />
    </>
  )
}
