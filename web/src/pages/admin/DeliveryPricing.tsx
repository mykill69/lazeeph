import { useState, type FormEvent } from 'react'
import { apost, ErrorNote, toast, useLoad } from './aui'

type Sizes = { small: number; medium: number; large: number }
type Fare = { base: number; base_km: number; per_km: number }
type Pricing = {
  pabakal: Fare & { extra_store_fee: number; max_stores: number; cut_pct: number; cut_multi_pct: number; cut_min: number; cut_cap: number; cut_multi_cap: number }
  padala: Fare & { size_fee: Sizes; max_kg: Sizes; cut_pct: number; cut_cap: Sizes }
}
type Cut = { fee: number; lazeeph: number }
type Example = { label: string; km: number; pabakal: Cut; pabakal_more: Cut; more_stores: number; padala_small: Cut; padala_medium: Cut; padala_large: Cut }
type Data = { city: { id: number; name: string }; pricing: Pricing; examples: Example[]; can_edit: boolean }

const SIZES = ['small', 'medium', 'large'] as const
const peso = (n: number) => `₱${Number.isInteger(n) ? n : n.toFixed(2)}`
const both = (c: Cut) => <>{peso(c.fee)} <span className="text-console-mute">· LazeePH {peso(c.lazeeph)}</span></>

/**
 * Dashboard card: what Pabakal and Padala cost and what LazeePH keeps, with worked examples (town, nearby barangay,
 * CPSU Main). The super admin edits the numbers here; new orders use them at once, jobs already taken keep theirs.
 * Sakay is free and never appears here.
 */
export default function DeliveryPricing() {
  const { data, error, setData } = useLoad<Data>('/admin/delivery-pricing')
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!data) return error ? <ErrorNote error={error} /> : null
  const { pabakal: pb, padala: pd } = data.pricing

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const n = (k: string) => Number(f.get(k))
    const sizes = (k: string) => Object.fromEntries(SIZES.map((s) => [s, n(`padala.${k}.${s}`)]))
    setErr(null); setBusy(true)
    try {
      const out = await apost<Pick<Data, 'pricing' | 'examples'>>('/admin/delivery-pricing', {
        city_id: data.city.id,
        pabakal: { base: n('pabakal.base'), base_km: n('pabakal.base_km'), per_km: n('pabakal.per_km'), extra_store_fee: n('pabakal.extra_store_fee'),
          cut_pct: n('pabakal.cut_pct'), cut_multi_pct: n('pabakal.cut_multi_pct'), cut_min: n('pabakal.cut_min'), cut_cap: n('pabakal.cut_cap'), cut_multi_cap: n('pabakal.cut_multi_cap') },
        padala: { base: n('padala.base'), base_km: n('padala.base_km'), per_km: n('padala.per_km'), cut_pct: n('padala.cut_pct'),
          size_fee: sizes('size_fee'), max_kg: sizes('max_kg'), cut_cap: sizes('cut_cap') },
      }, 'PUT')
      setData({ ...data, ...out }); setEdit(false); toast.ok('Delivery prices saved. New orders use them now.')
    } catch (x: any) { setErr(x.message); toast.err(`Not saved. ${x.message}`) } finally { setBusy(false) }
  }

  const num = (name: string, label: string, value: number, o: { max?: number; min?: number } = {}) => (
    <label key={name} className="text-xs text-console-mute">{label}
      <input name={name} type="number" inputMode="decimal" step="any" min={o.min ?? 0} max={o.max} required defaultValue={value} className="c-field mt-1" />
    </label>
  )

  return (
    <section className="c-panel p-4" aria-label="Pabakal and Padala prices">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">Pabakal and Padala prices · {data.city.name}</h2>
          <p className="mt-1 text-sm text-console-mute">Sakay (tricycle) is free: LazeePH takes nothing from rides.</p>
        </div>
        {data.can_edit && !edit && <button className="c-btn-primary" onClick={() => setEdit(true)}>Edit prices</button>}
      </div>

      {!edit ? (
        <>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl bg-console-panel2 p-3 text-sm">
              <p className="font-semibold text-white">Pabakal</p>
              <p className="mt-1 text-console-mute">Fee: <b className="text-white">{peso(pb.base)}</b> for the first {pb.base_km} km, then <b className="text-white">{peso(pb.per_km)}</b> a km. Each extra store <b className="text-white">+{peso(pb.extra_store_fee)}</b> (up to {pb.max_stores} stores).</p>
              <p className="mt-1 text-console-mute">LazeePH gets <b className="text-white">{pb.cut_pct}%</b> with one store (never over <b className="text-white">{peso(pb.cut_cap)}</b>), or <b className="text-white">{pb.cut_multi_pct}%</b> of the fee plus one store fee with more stores (never over <b className="text-white">{peso(pb.cut_multi_cap)}</b>, however many stores); at least <b className="text-white">{peso(pb.cut_min)}</b>.</p>
            </div>
            <div className="rounded-xl bg-console-panel2 p-3 text-sm">
              <p className="font-semibold text-white">Padala</p>
              <p className="mt-1 text-console-mute">Fee: <b className="text-white">{peso(pd.base)}</b> for the first {pd.base_km} km, then <b className="text-white">{peso(pd.per_km)}</b> a km. Medium <b className="text-white">+{peso(pd.size_fee.medium)}</b>, large <b className="text-white">+{peso(pd.size_fee.large)}</b>. Up to {pd.max_kg.small} / {pd.max_kg.medium} / {pd.max_kg.large} kg.</p>
              <p className="mt-1 text-console-mute">LazeePH gets <b className="text-white">{pd.cut_pct}%</b>, never over <b className="text-white">{peso(pd.cut_cap.small)} / {peso(pd.cut_cap.medium)} / {peso(pd.cut_cap.large)}</b> (small / medium / large).</p>
            </div>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-left text-xs text-console-mute">
                <th className="py-1.5 pr-3 font-medium">Trip</th><th className="py-1.5 pr-3 font-medium">Pabakal, 1 store</th><th className="py-1.5 pr-3 font-medium">Pabakal, {data.examples[0]?.more_stores ?? pb.max_stores} stores</th>
                <th className="py-1.5 pr-3 font-medium">Padala small</th><th className="py-1.5 pr-3 font-medium">Padala large</th>
              </tr></thead>
              <tbody className="tabular-nums text-white">
                {data.examples.map((x) => (
                  <tr key={x.label} className="border-t border-console-line">
                    <td className="py-1.5 pr-3">{x.label} <span className="text-console-mute">· {x.km} km</span></td>
                    <td className="py-1.5 pr-3">{both(x.pabakal)}</td><td className="py-1.5 pr-3">{both(x.pabakal_more)}</td>
                    <td className="py-1.5 pr-3">{both(x.padala_small)}</td><td className="py-1.5 pr-3">{both(x.padala_large)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-console-mute">Road distance. The rider keeps the fee; LazeePH's part is billed to the rider weekly.</p>
          </div>
        </>
      ) : (
        <form onSubmit={save} className="mt-3 space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-white">Pabakal</legend>
            <div className="grid gap-3 sm:grid-cols-4">
              {num('pabakal.base', 'Base fee (₱)', pb.base, { max: 500 })}
              {num('pabakal.base_km', 'Base covers (km)', pb.base_km, { max: 20 })}
              {num('pabakal.per_km', 'Each km after (₱)', pb.per_km, { max: 100 })}
              {num('pabakal.extra_store_fee', 'Each extra store (₱)', pb.extra_store_fee, { max: 200 })}
              {num('pabakal.cut_pct', 'LazeePH, 1 store (%)', pb.cut_pct, { max: 30 })}
              {num('pabakal.cut_multi_pct', 'LazeePH, more stores (%)', pb.cut_multi_pct, { max: 30 })}
              {num('pabakal.cut_min', 'LazeePH at least (₱)', pb.cut_min, { max: 200 })}
              {num('pabakal.cut_cap', 'LazeePH max, 1 store (₱)', pb.cut_cap, { max: 200 })}
              {num('pabakal.cut_multi_cap', 'LazeePH max, more stores (₱)', pb.cut_multi_cap, { max: 200 })}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-white">Padala</legend>
            <div className="grid gap-3 sm:grid-cols-4">
              {num('padala.base', 'Base fee (₱)', pd.base, { max: 500 })}
              {num('padala.base_km', 'Base covers (km)', pd.base_km, { max: 20 })}
              {num('padala.per_km', 'Each km after (₱)', pd.per_km, { max: 100 })}
              {num('padala.cut_pct', 'LazeePH (%)', pd.cut_pct, { max: 30 })}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {SIZES.map((s) => (
                <div key={s} className="space-y-2 rounded-xl bg-console-panel2 p-3">
                  <p className="text-xs font-semibold capitalize text-white">{s}</p>
                  {num(`padala.size_fee.${s}`, 'Added to the fee (₱)', pd.size_fee[s], { max: 500 })}
                  {num(`padala.max_kg.${s}`, 'Heaviest (kg, at most 10)', pd.max_kg[s], { max: 10, min: 0.5 })}
                  {num(`padala.cut_cap.${s}`, 'LazeePH never over (₱)', pd.cut_cap[s], { max: 200 })}
                </div>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-console-mute">New orders use these at once. A job a rider already took keeps the LazeePH share it was taken with.</p>
          <div className="flex gap-2">
            <button className="c-btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save prices'}</button>
            <button type="button" className="c-btn-ghost" onClick={() => { setEdit(false); setErr(null) }}>Cancel</button>
          </div>
          <ErrorNote error={err} />
        </form>
      )}
    </section>
  )
}
